'use client';

import { Table, type TableProps } from 'antd';
import { useMemo } from 'react';

// antd renders the <table> itself and has no prop for its accessible name, and the
// tables here are told apart by name (several share a tab). The wrapper is memoised so
// the table is not remounted on every poll.
export function OpsTable<T extends object>({
  label,
  ...props
}: TableProps<T> & { label: string }) {
  const components = useMemo(
    () => ({
      table: (p: React.ComponentProps<'table'>) => <table {...p} aria-label={label} />,
    }),
    [label],
  );
  return (
    <Table<T>
      size="small"
      pagination={props.dataSource && props.dataSource.length > 20 ? { pageSize: 20, size: 'small' } : false}
      components={components}
      {...props}
    />
  );
}
