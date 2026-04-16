import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

interface ChartPanelProps {
  title: string;
  type: 'line' | 'bar';
  data: Array<Record<string, unknown>>;
  dataKey: string;
  xKey?: string;
  color?: string;
  secondaryDataKey?: string;
  secondaryColor?: string;
}

export default function ChartPanel({
  title,
  type,
  data,
  dataKey,
  xKey = 'date',
  color = '#2196f3',
  secondaryDataKey,
  secondaryColor = '#ff9800',
}: ChartPanelProps) {
  if (!data || data.length === 0) {
    return (
      <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', marginBottom: '0.75rem' }}>
        <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 8 }}>{title}</div>
        <div style={{ color: '#888', fontSize: '0.8rem', textAlign: 'center', padding: '1rem 0' }}>No data yet</div>
      </div>
    );
  }

  const Chart = type === 'bar' ? BarChart : LineChart;

  return (
    <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', marginBottom: '0.75rem' }}>
      <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 8 }}>{title}</div>
      <ResponsiveContainer width="100%" height={180}>
        <Chart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
          <XAxis dataKey={xKey} tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} width={40} />
          <Tooltip />
          {type === 'bar' ? (
            <>
              <Bar dataKey={dataKey} fill={color} radius={[3, 3, 0, 0]} />
              {secondaryDataKey && <Bar dataKey={secondaryDataKey} fill={secondaryColor} radius={[3, 3, 0, 0]} />}
            </>
          ) : (
            <>
              <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} dot={false} />
              {secondaryDataKey && <Line type="monotone" dataKey={secondaryDataKey} stroke={secondaryColor} strokeWidth={2} dot={false} />}
            </>
          )}
        </Chart>
      </ResponsiveContainer>
    </div>
  );
}
