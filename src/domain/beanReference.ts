import type { Bean } from './types'

interface ReferenceEntry {
  name: string
  aliases: readonly string[]
  origin: Bean['origin']
  breeding: string
  producerNote?: string
}

interface ReferenceGroup {
  family: string
  entries: ReferenceEntry[]
}

// 《咖啡品种家族树-产地与庄园》中的栽培实例。选育地和栽培产地分别记录。
const groups: ReferenceGroup[] = [
  {
    family: '阿拉比卡 · 铁皮卡相关',
    entries: [
      {
        name: '牙买加蓝山',
        aliases: ['Jamaica Blue Mountain'],
        origin: { country: '牙买加', region: '蓝山', farm: 'Clifton Mount Estate', variety: '铁皮卡' },
        breeding: '蓝山为产地名称，图中的栽培实例为铁皮卡。'
      },
      {
        name: '科纳铁皮卡',
        aliases: ['Kona Typica'],
        origin: { country: '美国', region: '夏威夷大岛科纳', farm: 'Greenwell Farms', variety: '铁皮卡' },
        breeding: '夏威夷的铁皮卡栽培系。'
      },
      {
        name: '科纳铁皮卡 · Mauka Estate',
        aliases: ['Kona Typica'],
        origin: { country: '美国', region: '夏威夷大岛科纳', farm: 'Mauka Estate', variety: '铁皮卡' },
        breeding: '夏威夷的铁皮卡栽培系。'
      },
      {
        name: '象豆',
        aliases: ['Maragogipe'],
        origin: { country: '危地马拉', region: '韦韦特南戈', farm: 'Finca El Injerto', variety: '象豆' },
        breeding: '在巴西巴伊亚州发现的铁皮卡突变。'
      },
      {
        name: '肯特',
        aliases: ['Kent'],
        origin: { country: '印度', region: '卡纳塔克邦', variety: '肯特' },
        breeding: '在印度原迈索尔地区选育。',
        producerNote: 'Doddengudda Estate 为历史选育地。'
      },
      {
        name: 'SL34',
        aliases: [],
        origin: { country: '肯尼亚', region: '穆兰加郡', farm: 'Githaka Estate', variety: 'SL34' },
        breeding: '肯尼亚选育，属铁皮卡基因群。'
      }
    ]
  },
  {
    family: '阿拉比卡 · 波旁相关',
    entries: [
      {
        name: '红波旁',
        aliases: ['Red Bourbon'],
        origin: { country: '萨尔瓦多', region: '圣安娜', farm: 'Finca La Guachoca', variety: '红波旁' },
        breeding: '波旁的红果类型，波旁在留尼汪发展。'
      },
      {
        name: '黄波旁',
        aliases: ['Yellow Bourbon'],
        origin: { country: '巴西', region: '米纳斯吉拉斯州南部', farm: 'Fazenda Monte Alto', variety: '黄波旁' },
        breeding: '在巴西选育的黄果类型。'
      },
      {
        name: '尖身波旁',
        aliases: ['Bourbon Pointu', 'Laurina'],
        origin: { country: '法国', region: '留尼汪岛圣保罗', farm: 'Domaine des Caféiers', variety: '尖身波旁' },
        breeding: '留尼汪的低咖啡因波旁突变。',
        producerNote: '庄园又名 Ferme Sliti。'
      },
      {
        name: '卡杜拉',
        aliases: ['Caturra'],
        origin: { country: '哥伦比亚', region: '慧兰', farm: 'Finca Monteblanco', variety: '卡杜拉' },
        breeding: '在巴西发现的波旁矮化突变。',
        producerNote: '庄园实例为红卡杜拉。'
      },
      {
        name: '帕卡斯',
        aliases: ['Pacas'],
        origin: { country: '萨尔瓦多', farm: 'Finca La Esperanza', variety: '帕卡斯' },
        breeding: '在萨尔瓦多发现的波旁矮化突变。'
      },
      {
        name: 'SL28',
        aliases: [],
        origin: { country: '肯尼亚', region: '穆兰加郡', farm: 'Githaka Estate', variety: 'SL28' },
        breeding: '肯尼亚选育，属波旁基因群。'
      }
    ]
  },
  {
    family: '阿拉比卡杂交',
    entries: [
      {
        name: '新世界',
        aliases: ['Mundo Novo'],
        origin: { country: '巴西', region: '喜拉多', farm: 'Fazenda Novo Horizonte', variety: '新世界' },
        breeding: '巴西圣保罗州的铁皮卡与波旁杂交。'
      },
      {
        name: '卡杜艾',
        aliases: ['Catuaí'],
        origin: { country: '危地马拉', region: '韦韦特南戈', farm: 'Finca El Injerto', variety: '卡杜艾' },
        breeding: '在巴西以新世界和卡杜拉选育。',
        producerNote: '庄园实例为红卡杜艾。'
      },
      {
        name: '帕卡马拉',
        aliases: ['Pacamara'],
        origin: { country: '萨尔瓦多', region: '查拉特南戈', farm: 'Finca Santa Rosa', variety: '帕卡马拉' },
        breeding: '在萨尔瓦多以帕卡斯和象豆选育。'
      }
    ]
  },
  {
    family: '阿拉比卡 · 埃塞原生相关',
    entries: [
      {
        name: '瑰夏',
        aliases: ['Geisha', 'Gesha'],
        origin: { country: '巴拿马', region: '博克特', farm: '翡翠庄园', variety: '瑰夏' },
        breeding: '埃塞俄比亚采集，图中的栽培实例为巴拿马系。'
      },
      {
        name: '74158',
        aliases: ['JARC 74158'],
        origin: { country: '埃塞俄比亚', region: '锡达马', variety: '74158' },
        breeding: '埃塞俄比亚 JARC 选育编号。',
        producerNote: '生产者 Basha Bekele（Basha）。'
      },
      {
        name: '库鲁米',
        aliases: ['Kurume'],
        origin: { country: '埃塞俄比亚', region: '耶加雪菲', variety: '库鲁米' },
        breeding: '埃塞俄比亚地方类型。',
        producerNote: '小农 Mengeshe Gumi，实例与 Woleshu 同批。'
      },
      {
        name: '地方品种群',
        aliases: ['Landraces', 'Heirloom'],
        origin: { country: '埃塞俄比亚', region: '班奇马吉', farm: 'Gesha Village', variety: '地方品种群' },
        breeding: '地方品种的统称。',
        producerNote: '庄园实例使用 Gori Gesha 材料。'
      },
      {
        name: '粉波旁',
        aliases: ['Pink Bourbon'],
        origin: { country: '哥伦比亚', region: '慧兰', farm: 'Finca Monteblanco', variety: '粉波旁' },
        breeding: '送检样本接近埃塞地方种，血统尚未统一。',
        producerNote: '庄园实例使用此商品名。'
      }
    ]
  },
  {
    family: '阿拉比卡 · 抗病育种相关',
    entries: [
      {
        name: '卡蒂姆',
        aliases: ['Catimor'],
        origin: { country: '中国', region: '云南保山芒宽', farm: '田田庄园', variety: '卡蒂姆' },
        breeding: '卡杜拉与帝汶杂交种育成的品种组。'
      },
      {
        name: '萨奇莫',
        aliases: ['Sarchimor'],
        origin: { country: '洪都拉斯', region: '圣巴巴拉', farm: 'Finca Etel', variety: '萨奇莫' },
        breeding: '维拉萨奇与帝汶杂交种育成的品种组。',
        producerNote: '庄园实例为 Parainema 系。'
      },
      {
        name: '卡斯蒂略',
        aliases: ['Castillo'],
        origin: { country: '哥伦比亚', region: '考卡省', farm: 'Finca El Paraíso', variety: '卡斯蒂略' },
        breeding: '由哥伦比亚 Cenicafé 选育。',
        producerNote: '庄园实例为 Villa Rosita 批次。'
      },
      {
        name: '鲁伊鲁 11',
        aliases: ['Ruiru 11'],
        origin: { country: '肯尼亚', region: '穆兰加郡', farm: 'Githaka Estate', variety: '鲁伊鲁 11' },
        breeding: '在肯尼亚鲁伊鲁选育的复合杂交品种。'
      },
      {
        name: '巴蒂安',
        aliases: ['Batian'],
        origin: { country: '肯尼亚', region: '中部产区', farm: 'Kabumbu Estate', variety: '巴蒂安' },
        breeding: '在肯尼亚鲁伊鲁选育的复合品种。'
      }
    ]
  },
  {
    family: '中粒咖啡 · 栽培类型',
    entries: [
      {
        name: '罗布斯塔型',
        aliases: ['Robusta'],
        origin: { country: '印度', region: '奇克马加卢尔', farm: 'Sethuraman Estate', variety: '罗布斯塔型' },
        breeding: '中粒咖啡常见的栽培和贸易名称。'
      },
      {
        name: '恩甘达型',
        aliases: ['Nganda'],
        origin: { country: '乌干达', region: '布科曼辛比', variety: '恩甘达型' },
        breeding: '乌干达中粒咖啡的地方栽培类型。',
        producerNote: 'Belco 项目农户群。'
      }
    ]
  },
  {
    family: '种间杂交',
    entries: [
      {
        name: '帝汶杂交种',
        aliases: ['Híbrido de Timor'],
        origin: { country: '东帝汶', region: '埃尔梅拉', variety: '帝汶杂交种' },
        breeding: '帝汶岛上阿拉比卡与中粒咖啡的自然杂交。',
        producerNote: 'Fatubesi 小农群，实例与铁皮卡同批。'
      },
      {
        name: '阿拉布斯塔',
        aliases: ['Arabusta'],
        origin: { country: '肯尼亚', region: '布西亚／西亚亚', variety: '阿拉布斯塔' },
        breeding: '阿拉比卡与四倍体中粒咖啡人工杂交。',
        producerNote: 'KALRO-Alupe／Siaya ATC 为试验点。'
      }
    ]
  },
  {
    family: '利比里卡 · C. liberica',
    entries: [
      {
        name: '大粒咖啡',
        aliases: ['Liberica'],
        origin: { country: '马来西亚', region: '柔佛州古来', farm: 'MY LIBERICA 农场', variety: '大粒咖啡' },
        breeding: '原生于西非。'
      },
      {
        name: '巴拉科',
        aliases: ['Kapeng Barako'],
        origin: { country: '菲律宾', region: '八打雁省', farm: 'Elaine Barrios 家族农场', variety: '大粒咖啡' },
        breeding: '菲律宾地方称呼，图中的栽培实例为利比里卡。'
      }
    ]
  },
  {
    family: '埃克塞尔萨 · C. dewevrei',
    entries: [
      {
        name: '高产咖啡',
        aliases: ['Excelsa', 'C. dewevrei'],
        origin: { country: '乌干达', region: '卢韦罗区齐罗布韦', variety: '高产咖啡' },
        breeding: '来源范围为中非至乌干达，按图中引用的邱园名录单列。',
        producerNote: 'Zirobwe 农户群。'
      }
    ]
  },
  {
    family: '其他代表物种',
    entries: [
      {
        name: '狭叶咖啡',
        aliases: ['C. stenophylla'],
        origin: { country: '塞拉利昂', variety: '狭叶咖啡' },
        breeding: '原生于西非，包括塞拉利昂等地。',
        producerNote: '邱园合作恢复试种，未核实具名庄园。'
      },
      {
        name: '丁香咖啡',
        aliases: ['C. eugenioides'],
        origin: { country: '哥伦比亚', region: '考卡山谷省卡利', farm: 'Inmaculada Coffee Farms', variety: '丁香咖啡' },
        breeding: '原生于东非和中非东部，为阿拉比卡的亲缘种。'
      },
      {
        name: '总状咖啡',
        aliases: ['C. racemosa'],
        origin: { country: '南非', region: '夸祖鲁-纳塔尔省', farm: 'Cultivar Coffee', variety: '总状咖啡' },
        breeding: '原生于非洲东南部。',
        producerNote: '生产实例位于赫卢赫卢韦。'
      },
      {
        name: '低因野生种',
        aliases: ['C. charrieriana'],
        origin: { country: '喀麦隆', variety: '低因野生种' },
        breeding: '原生于喀麦隆西南部，天然不含咖啡因。',
        producerNote: '未核实商业庄园。'
      }
    ]
  }
]

export const BEAN_REFERENCES = groups.flatMap(({ family, entries }) =>
  entries.map(({ name, origin, ...details }) => ({ name, origin, reference: { family, ...details } }))
)
