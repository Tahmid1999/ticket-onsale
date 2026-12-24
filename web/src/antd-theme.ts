import type { ThemeConfig } from 'antd';

// antd's stock blue (4.1:1 on white) and red (3.3:1) are under the 4.5:1 these pages are
// held to. Each is the next step or two darker in antd's own scale. The hover antd derives
// from the darker blue is lighter and falls short again (4.2:1), so hover goes darker.
// An empty table's "no data" line borrows the disabled grey (1.8:1), but it is text to read.
export const ANTD_THEME: ThemeConfig = {
  token: { colorPrimary: '#0958d9', colorPrimaryHover: '#003eb3', colorError: '#cf1322' },
  components: { Table: { colorTextDisabled: 'rgba(0, 0, 0, 0.65)' } },
};
