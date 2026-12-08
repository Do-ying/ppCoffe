#!/bin/sh
# 在已有的 ppCoffe fnOS Compose 项目中发布仅开放 /pocket/ 的本地网页版。
set -eu

archive="${1:?用法: install-browser-web.sh <tar.gz> <sha256>}"
checksum="${2:?缺少 SHA-256}"
root=/vol2/1000/public/ppcoffe
container=ppcoffe-web
origin=http://127.0.0.1:8081
api_origin=http://127.0.0.1:8080
cd "$root"

test "$(docker inspect "$container" --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}')" = "$root"
test -d web/dist
test -f web/nginx.conf
test -f web/Dockerfile
printf '%s  %s\n' "$checksum" "$archive" | sha256sum -c -

previous=$(docker inspect "$container" --format '{{.Image}}')
api=$(docker inspect ppcoffe-api --format '{{.Id}} {{.State.StartedAt}}')
curl -fsS "$api_origin/api/v1/health" | grep -q '"ok":true'
release=$(mktemp -d "$root/.release-browser.XXXXXX")
revision=$(printf '%.12s' "$checksum")
base_image="ppcoffe/web:browser-previous-$(printf '%.12s' "${previous#sha256:}")"
image="ppcoffe/web:browser-only-0.1.0-8-$revision"
mkdir "$release/pocket"
tar -xzf "$archive" -C "$release/pocket"
test -s "$release/pocket/sw.js"
test -s "$release/pocket/manifest.webmanifest"
cat > "$release/nginx.conf" <<'EOF'
server {
    listen 80 default_server;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;

    location = /pocket/sw.js {
        default_type application/javascript;
        add_header Cache-Control "no-cache" always;
        try_files $uri =404;
    }

    location = /pocket/manifest.webmanifest {
        default_type application/manifest+json;
        add_header Cache-Control "no-cache" always;
        try_files $uri =404;
    }

    location ^~ /pocket/ {
        add_header Cache-Control "no-cache" always;
        try_files $uri $uri/ =404;
    }

    location / { return 404; }
}
EOF

sed 's#http://127\.0\.0\.1/ || exit 1#http://127.0.0.1/pocket/ || exit 1#' \
    web/Dockerfile > "$release/persistent.Dockerfile"
grep -Fq 'http://127.0.0.1/pocket/' "$release/persistent.Dockerfile"

docker tag "$previous" "$base_image"
cat > "$release/Dockerfile" <<EOF
FROM $base_image
RUN rm -rf /usr/share/nginx/html/pocket
COPY pocket/ /usr/share/nginx/html/pocket/
COPY nginx.conf /etc/nginx/conf.d/default.conf
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1/pocket/ || exit 1
EOF
docker build --pull=false --network=none -t "$image" "$release"
docker run --rm --network none --entrypoint nginx "$image" -t

published=false
persisted=false
rollback() {
    code=$?
    trap - EXIT
    if [ "$published" = true ]; then
        docker tag "$base_image" ppcoffe/web:latest
        docker compose up -d --no-deps --no-build --pull never web
    fi
    if [ "$persisted" = true ]; then
        if [ -d web/dist/pocket ]; then mv web/dist/pocket "$release/rejected-pocket"; fi
        if [ -d "$release/previous-pocket" ]; then mv "$release/previous-pocket" web/dist/pocket; fi
        cp "$release/previous-nginx.conf" web/nginx.conf
        cp "$release/previous.Dockerfile" web/Dockerfile
    fi
    exit "$code"
}
trap rollback EXIT
cp web/nginx.conf "$release/previous-nginx.conf"
cp web/Dockerfile "$release/previous.Dockerfile"
cp -a "$release/pocket" "$release/pending-pocket"
if [ -d web/dist/pocket ]; then mv web/dist/pocket "$release/previous-pocket"; fi
persisted=true
mv "$release/pending-pocket" web/dist/pocket
cp "$release/nginx.conf" web/nginx.conf
cp "$release/persistent.Dockerfile" web/Dockerfile

docker tag "$image" ppcoffe/web:latest
published=true
docker compose up -d --no-deps --no-build --pull never web

ready=false
for attempt in $(seq 1 15); do
    if curl -fsS --max-time 3 "$origin/pocket/" -o "$release/served.html" 2>/dev/null &&
        cmp "$release/pocket/index.html" "$release/served.html"; then
        ready=true
        break
    fi
    sleep 1
done
test "$ready" = true
curl -fsS "$origin/pocket/sw.js" -o "$release/served-sw.js"
cmp "$release/pocket/sw.js" "$release/served-sw.js"
curl -fsS "$origin/pocket/manifest.webmanifest" -o "$release/served-manifest"
cmp "$release/pocket/manifest.webmanifest" "$release/served-manifest"
for path in / /index.html /api/v1/health; do
    test "$(curl -sS -o /dev/null -w '%{http_code}' "$origin$path")" = 404
done
test "$(docker inspect ppcoffe-api --format '{{.Id}} {{.State.StartedAt}}')" = "$api"
curl -fsS "$api_origin/api/v1/health" | grep -q '"ok":true'
trap - EXIT
printf '浏览器本地版发布成功\n入口路径: /pocket/\n镜像: %s\n回滚镜像: %s\n发布目录: %s\n' "$image" "$base_image" "$release"
