import Capacitor
import Foundation
import ImageIO
import PhotosUI
import SQLite3
import UIKit
import UniformTypeIdentifiers
import WebKit

final class CoffeeViewController: CAPBridgeViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        guard let webView else { return }

        let container = UIView()
        container.backgroundColor = .systemBackground
        view = container
        container.addSubview(webView)
        webView.translatesAutoresizingMaskIntoConstraints = false

        // Keep web controls below the native status bar, including on notched screens.
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: container.safeAreaLayoutGuide.topAnchor),
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor)
        ])
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(LocalStorePlugin())
    }
}

@objc(LocalStorePlugin)
final class LocalStorePlugin: CAPPlugin, CAPBridgedPlugin, PHPickerViewControllerDelegate, UIDocumentPickerDelegate {
    let identifier = "LocalStorePlugin"
    let jsName = "LocalStore"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickPhotos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeImage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readImage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exportBackup", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteImage", returnType: CAPPluginReturnPromise)
    ]

    private let queue = DispatchQueue(label: "com.ppcoffe.local-store")
    private let tables = ["beans", "brews", "roasts", "equipment", "uploads", "restEvents", "recipes", "flavorCategories"]
    private var photoCall: CAPPluginCall?
    private var backupCall: CAPPluginCall?
    private let backupFile = FileManager.default.temporaryDirectory.appendingPathComponent("ppCoffe-backup.json")

    private struct StoreError: LocalizedError {
        let errorDescription: String?
        init(_ message: String) { errorDescription = message }
    }

    @objc func load(_ call: CAPPluginCall) {
        perform(call) {
            let snapshot = try self.withDatabase { db in
                var result = [String: [[String: Any]]]()
                for table in self.tables {
                    let statement = try self.prepare("SELECT payload FROM \(table) ORDER BY position, id", db)
                    defer { sqlite3_finalize(statement) }
                    var rows = [[String: Any]]()
                    while true {
                        let status = sqlite3_step(statement)
                        if status == SQLITE_DONE { break }
                        guard status == SQLITE_ROW, let text = sqlite3_column_text(statement, 0) else {
                            throw self.databaseError(db)
                        }
                        let bytes = Data(String(cString: text).utf8)
                        guard let row = try JSONSerialization.jsonObject(with: bytes) as? [String: Any] else {
                            throw StoreError("本地记录格式不正确")
                        }
                        rows.append(row)
                    }
                    result[table] = rows
                }
                return String(decoding: try JSONSerialization.data(withJSONObject: result), as: UTF8.self)
            }
            let directory = try self.storageDirectory().appendingPathComponent("images", isDirectory: true)
            return ["snapshot": snapshot, "imageDirectory": directory.absoluteString]
        }
    }

    @objc func save(_ call: CAPPluginCall) {
        perform(call) {
            guard let snapshot = call.getString("snapshot"),
                  let data = try JSONSerialization.jsonObject(with: Data(snapshot.utf8)) as? [String: [[String: Any]]] else {
                throw StoreError("本地记录格式不正确")
            }
            try self.withDatabase { db in
                try self.execute("BEGIN IMMEDIATE", db)
                do {
                    for table in self.tables {
                        if (table == "recipes" || table == "flavorCategories"), data[table] == nil { continue }
                        guard let rows = data[table] else { throw StoreError("缺少本地记录数据") }
                        try self.replaceRows(rows, in: table, db)
                    }
                    try self.execute("COMMIT", db)
                } catch {
                    try? self.execute("ROLLBACK", db)
                    throw error
                }
            }
            return [:]
        }
    }

    @objc func pickPhotos(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.photoCall == nil, let controller = self.bridge?.viewController,
                  controller.presentedViewController == nil else {
                call.reject("暂时无法打开相册")
                return
            }
            var config = PHPickerConfiguration(photoLibrary: .shared())
            config.filter = .images
            config.selectionLimit = min(9, max(1, call.getInt("limit") ?? 1))
            let picker = PHPickerViewController(configuration: config)
            picker.delegate = self
            self.photoCall = call
            controller.present(picker, animated: true)
        }
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let call = photoCall else { return }
        guard !results.isEmpty else {
            photoCall = nil
            call.resolve(["images": []])
            return
        }
        let group = DispatchGroup()
        var images = [[String: Any]?](repeating: nil, count: results.count)
        for (index, result) in results.enumerated() {
            group.enter()
            readPhoto(result.itemProvider) { image in
                DispatchQueue.main.async {
                    images[index] = image
                    group.leave()
                }
            }
        }
        group.notify(queue: .main) {
            self.photoCall = nil
            let selected = images.compactMap { $0 }
            if selected.isEmpty { call.reject("读取相册图片失败") }
            else { call.resolve(["images": selected, "failed": results.count - selected.count]) }
        }
    }

    private func readPhoto(_ provider: NSItemProvider, completion: @escaping ([String: Any]?) -> Void) {
        let imageType = provider.registeredTypeIdentifiers.first(where: {
            UTType($0)?.conforms(to: .image) == true
        }) ?? UTType.image.identifier
        provider.loadFileRepresentation(forTypeIdentifier: imageType) { url, _ in
            let options = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 1280
            ] as CFDictionary
            guard let url, let source = CGImageSourceCreateWithURL(url as CFURL, nil),
                  let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options),
                  let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.82) else {
                completion(nil)
                return
            }
            completion(["path": "data:image/jpeg;base64," + jpeg.base64EncodedString(), "size": jpeg.count])
        }
    }

    @objc func writeImage(_ call: CAPPluginCall) {
        perform(call) {
            let path = try self.imageURL(call)
            guard let dataUri = call.getString("dataUri"),
                  let comma = dataUri.firstIndex(of: ","),
                  dataUri[..<comma].range(of: #"^data:image/(jpeg|png|webp|gif);base64$"#, options: .regularExpression) != nil,
                  let data = Data(base64Encoded: String(dataUri[dataUri.index(after: comma)...])),
                  !data.isEmpty else {
                throw StoreError("无法读取图片")
            }
            try FileManager.default.createDirectory(at: path.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: path, options: .atomic)
            return ["sizeBytes": data.count]
        }
    }

    @objc func readImage(_ call: CAPPluginCall) {
        perform(call) {
            let bytes = try Data(contentsOf: self.imageURL(call))
            guard !bytes.isEmpty else { throw StoreError("备份照片为空") }
            return ["base64": bytes.base64EncodedString()]
        }
    }

    @objc func exportBackup(_ call: CAPPluginCall) {
        queue.async {
            do {
                let bytes = Data((call.getString("chunk") ?? "").utf8)
                if call.getBool("first") == true {
                    try bytes.write(to: self.backupFile, options: .atomic)
                } else {
                    let handle = try FileHandle(forWritingTo: self.backupFile)
                    defer { try? handle.close() }
                    try handle.seekToEnd()
                    try handle.write(contentsOf: bytes)
                }
                guard call.getBool("last") == true else { call.resolve(); return }
                DispatchQueue.main.async {
                    guard let controller = self.bridge?.viewController, controller.presentedViewController == nil else {
                        try? FileManager.default.removeItem(at: self.backupFile)
                        call.reject("暂时无法打开文件选择器")
                        return
                    }
                    self.backupCall = call
                    let picker = UIDocumentPickerViewController(forExporting: [self.backupFile], asCopy: true)
                    picker.delegate = self
                    controller.present(picker, animated: true)
                }
            } catch {
                try? FileManager.default.removeItem(at: self.backupFile)
                call.reject("备份文件写入失败", "LOCAL_STORAGE", error)
            }
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        try? FileManager.default.removeItem(at: backupFile)
        backupCall?.resolve()
        backupCall = nil
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        try? FileManager.default.removeItem(at: backupFile)
        backupCall?.reject("已取消导出")
        backupCall = nil
    }

    @objc func deleteImage(_ call: CAPPluginCall) {
        perform(call) {
            let path = try self.imageURL(call)
            if FileManager.default.fileExists(atPath: path.path) {
                try FileManager.default.removeItem(at: path)
            }
            return [:]
        }
    }

    private func perform(_ call: CAPPluginCall, _ action: @escaping () throws -> [String: Any]) {
        queue.async {
            do { call.resolve(try action()) }
            catch { call.reject(error.localizedDescription, "LOCAL_STORAGE", error) }
        }
    }

    private func storageDirectory() throws -> URL {
        let directory = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("ppCoffe", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory
    }

    private func imageURL(_ call: CAPPluginCall) throws -> URL {
        guard let key = call.getString("key"),
              key.range(of: #"^(bean|brew|equipment)/[A-Za-z0-9][A-Za-z0-9._-]*$"#, options: .regularExpression) != nil else {
            throw StoreError("无效的图片文件名")
        }
        return try storageDirectory().appendingPathComponent("images", isDirectory: true).appendingPathComponent(key)
    }

    private func withDatabase<T>(_ action: (OpaquePointer) throws -> T) throws -> T {
        let path = try storageDirectory().appendingPathComponent("ppcoffe.sqlite3").path
        var connection: OpaquePointer?
        defer { sqlite3_close(connection) }
        guard sqlite3_open(path, &connection) == SQLITE_OK, let db = connection else {
            throw StoreError("无法打开本地数据库")
        }
        sqlite3_busy_timeout(db, 5_000)
        for table in tables {
            try execute("CREATE TABLE IF NOT EXISTS \(table) (id TEXT PRIMARY KEY, position INTEGER NOT NULL, payload TEXT NOT NULL)", db)
        }
        return try action(db)
    }

    private func replaceRows(_ rows: [[String: Any]], in table: String, _ db: OpaquePointer) throws {
        try execute("DELETE FROM \(table)", db)
        let statement = try prepare("INSERT INTO \(table) (id, position, payload) VALUES (?, ?, ?)", db)
        defer { sqlite3_finalize(statement) }
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for (position, row) in rows.enumerated() {
            guard let id = row["id"] as? String, !id.isEmpty else {
                throw StoreError("本地记录缺少编号")
            }
            let payload = String(decoding: try JSONSerialization.data(withJSONObject: row), as: UTF8.self)
            guard sqlite3_bind_text(statement, 1, id, -1, transient) == SQLITE_OK,
                  sqlite3_bind_int64(statement, 2, Int64(position)) == SQLITE_OK,
                  sqlite3_bind_text(statement, 3, payload, -1, transient) == SQLITE_OK,
                  sqlite3_step(statement) == SQLITE_DONE else {
                throw databaseError(db)
            }
            sqlite3_reset(statement)
        }
    }

    private func prepare(_ sql: String, _ db: OpaquePointer) throws -> OpaquePointer {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let statement else {
            throw databaseError(db)
        }
        return statement
    }

    private func execute(_ sql: String, _ db: OpaquePointer) throws {
        guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw databaseError(db) }
    }

    private func databaseError(_ db: OpaquePointer) -> StoreError {
        StoreError("写入或读取本地数据失败：\(String(cString: sqlite3_errmsg(db)))")
    }
}
