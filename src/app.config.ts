export default defineAppConfig({
  pages: [
    'pages/home/index',
    'pages/brew/list/index',
    'pages/bean/list/index',
    'pages/brew/bean/index',
    'pages/brew/method/index',
    'pages/brew/equipment/index',
    'pages/brew/recipe/index',
    'pages/brew/recipe-edit/index',
    'pages/brew/timer/index',
    'pages/brew/params/index',
    'pages/brew/flavor/index',
    'pages/brew/detail/index',
    'pages/bean/detail/index',
    'pages/bean/flavor/index',
    'pages/bean/edit/index',
    'pages/bean/rest/index',
    'pages/roast/list/index',
    'pages/roast/edit/index',
    'pages/equipment/list/index',
    'pages/equipment/edit/index',
    'pages/curve/index/index',
    'pages/settings/index',
    'pages/settings/bean-vision/index',
    'pages/settings/flavors/index'
  ],
  window: {
    backgroundTextStyle: 'dark',
    navigationBarBackgroundColor: '#151619',
    navigationBarTitleText: 'ppCoffe',
    navigationBarTextStyle: 'white',
    backgroundColor: '#151619'
  },
  tabBar: {
    color: '#BEC1C9',
    selectedColor: '#EFEFF1',
    backgroundColor: '#202124',
    borderStyle: 'black',
    list: [
      {
        pagePath: 'pages/home/index',
        text: '首页',
        iconPath: 'assets/tabbar/home-normal.png',
        selectedIconPath: 'assets/tabbar/home-active.png'
      },
      {
        pagePath: 'pages/equipment/list/index',
        text: '器具',
        iconPath: 'assets/tabbar/equipment-normal.png',
        selectedIconPath: 'assets/tabbar/equipment-active.png'
      },
      {
        pagePath: 'pages/brew/list/index',
        text: '记录',
        iconPath: 'assets/tabbar/log-normal.png',
        selectedIconPath: 'assets/tabbar/log-active.png'
      }
    ]
  }
})
