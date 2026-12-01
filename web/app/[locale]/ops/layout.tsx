import { AntdRegistry } from '@ant-design/nextjs-registry';

// antd lives only under this segment, so the fan pages never download it.
export default function OpsLayout({ children }: { children: React.ReactNode }) {
  return <AntdRegistry>{children}</AntdRegistry>;
}
