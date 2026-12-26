// Keep the same semantic colors in native controls and in portal-rendered dialogs.
export const designTokens = {
  colorPrimary: '#327297', colorInfo: '#327297', colorLink: '#327297',
  colorPrimaryHover: '#276385', colorLinkHover: '#29688c', colorPrimaryActive: '#245f82',
  colorPrimaryBg: '#e7f5fe', colorPrimaryBgHover: '#dcf0fc',
  colorSuccess: '#307865', colorWarning: '#916339', colorError: '#a54946',
  colorInfoBg: '#f1faff', colorInfoBorder: '#cdeafa', colorInfoText: '#336c90',
  colorSuccessBg: '#edfbf6', colorSuccessBorder: '#ccefe3', colorSuccessText: '#2d7160',
  colorWarningBg: '#fff9ef', colorWarningBorder: '#f6e6cb', colorWarningText: '#805625',
  colorErrorBg: '#fff4f3', colorErrorBorder: '#f8dedf', colorErrorText: '#974540',
  colorText: '#294459', colorTextSecondary: '#556f80', colorTextTertiary: '#587184',
  colorTextPlaceholder: '#607688', colorBgLayout: '#f7fbfe', colorBgContainer: '#ffffff',
  colorBorder: '#ccdfe9', colorBorderSecondary: '#e6f0f6', colorSplit: '#e6f0f6',
  colorFillQuaternary: '#f8fcff', controlItemBgHover: '#f4fafe', controlItemBgActive: '#e7f5fe',
  borderRadius: 12, borderRadiusLG: 20, controlHeight: 40, fontSize: 14,
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
  boxShadow: '0 4px 18px rgba(15,16,21,.06)',
  boxShadowSecondary: '0 12px 40px rgba(15,16,21,.12), 0 1px 5px rgba(15,16,21,.05)',
};
export const componentTokens = {
  Button: { primaryShadow: 'none', defaultShadow: 'none', fontWeight: 500, borderRadius: 18 },
  Input: { activeShadow: '0 0 0 3px rgb(86 118 150 / 14%)' },
  Select: { optionSelectedBg: '#e7f5fe', optionSelectedColor: '#276385', optionActiveBg: '#f4fafe' },
  Table: { headerBg: '#f4fafe', headerColor: '#49697b', headerSplitColor: 'transparent',
    cellPaddingBlock: 15, borderColor: '#e8f2f6', rowHoverBg: '#f6fcfe' },
  Segmented: { trackBg: '#eaf4f9', itemSelectedBg: '#ffffff', itemSelectedColor: '#294459' },
};
