'use client';
import '@ant-design/v5-patch-for-react-19';
import { App, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { designTokens, componentTokens } from '@/lib/design-tokens';
export default function Providers({ children }: { children: React.ReactNode }) {
  return <ConfigProvider locale={zhCN} form={{validateMessages:{
    required:'请填写${label}',whitespace:'请填写${label}，不能只输入空格',
    string:{min:'${label}至少需要${min}个字符',max:'${label}最多允许${max}个字符',range:'${label}需要${min}至${max}个字符'},
    number:{min:'${label}不能小于${min}',max:'${label}不能大于${max}',range:'请将${label}设在${min}至${max}之间'},
    types:{number:'请在${label}中填写数字',integer:'请在${label}中填写整数',url:'请填写完整的服务地址'},
  }}} theme={{ token: designTokens, components: componentTokens }}><App>{children}</App></ConfigProvider>;
}
