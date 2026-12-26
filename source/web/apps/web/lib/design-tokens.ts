// Keep the same semantic colors in native controls and in portal-rendered dialogs.
export const designTokens = {
  colorPrimary: '#405f80', colorInfo: '#405f80', colorLink: '#405f80',
  colorPrimaryHover: '#324f70', colorLinkHover: '#314e6e', colorPrimaryActive: '#2e4664',
  colorPrimaryBg: '#ebf0f5', colorPrimaryBgHover: '#e2e9f0',
  colorSuccess: '#417661', colorWarning: '#976832', colorError: '#a54946',
  colorInfoBg: '#f4f7fa', colorInfoBorder: '#dce4ec', colorInfoText: '#3a5879',
  colorSuccessBg: '#eff5f2', colorSuccessBorder: '#d7e5de', colorSuccessText: '#34604c',
  colorWarningBg: '#f9f6ef', colorWarningBorder: '#eae0ce', colorWarningText: '#755021',
  colorErrorBg: '#fbf2f1', colorErrorBorder: '#efdedc', colorErrorText: '#974540',
  colorText: '#1d1d1f', colorTextSecondary: '#626268', colorTextTertiary: '#6c6c72',
  colorTextPlaceholder: '#727278', colorBgLayout: '#f5f5f7', colorBgContainer: '#ffffff',
  colorBorder: '#d4d4d9', colorBorderSecondary: '#e9e9ed', colorSplit: '#e9e9ed',
  colorFillQuaternary: '#f6f6f8', controlItemBgHover: '#f5f5f7', controlItemBgActive: '#ebf0f5',
  borderRadius: 12, borderRadiusLG: 20, controlHeight: 40, fontSize: 14,
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
  boxShadow: '0 4px 18px rgba(15,16,21,.06)',
  boxShadowSecondary: '0 12px 40px rgba(15,16,21,.12), 0 1px 5px rgba(15,16,21,.05)',
};
export const componentTokens = {
  Button: { primaryShadow: 'none', defaultShadow: 'none', fontWeight: 500, borderRadius: 18 },
  Input: { activeShadow: '0 0 0 3px rgb(86 118 150 / 14%)' },
  Select: { optionSelectedBg: '#ebf0f5', optionSelectedColor: '#324f70', optionActiveBg: '#f5f5f7' },
  Table: { headerBg: '#f7f7f9', headerColor: '#57575e', headerSplitColor: 'transparent',
    cellPaddingBlock: 15, borderColor: '#ececef', rowHoverBg: '#f7f9fc' },
  Segmented: { trackBg: '#ededf0', itemSelectedBg: '#ffffff', itemSelectedColor: '#1d1d1f' },
};
