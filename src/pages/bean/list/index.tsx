import { View } from '@tarojs/components'
import BackBar from '../../../components/back-bar'
import BeanLibrary from '../../../components/bean-library'
import { useResolvedTheme } from '../../../store/useTheme'

export default function BeanListPage() {
  const { themeClass } = useResolvedTheme()
  return (
    <View className={`page ${themeClass}`}>
      <BackBar />
      <View className="page__body">
        <BeanLibrary />
      </View>
    </View>
  )
}
