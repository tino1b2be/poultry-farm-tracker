interface Alert {
  type: string;
  message: string;
}

interface AlertBannerProps {
  alerts: Alert[];
}

const alertStyles: Record<string, { bg: string; border: string; icon: string }> = {
  mortality: { bg: '#fdecea', border: '#f44336', icon: '⚠️' },
  egg_production: { bg: '#fff3e0', border: '#ff9800', icon: '🥚' },
  vaccination: { bg: '#e3f2fd', border: '#2196f3', icon: '💉' },
  batch_end: { bg: '#fff8e1', border: '#ffc107', icon: '⏰' },
};

export default function AlertBanner({ alerts }: AlertBannerProps) {
  if (!alerts || alerts.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: '0.75rem' }}>
      {alerts.map((alert, i) => {
        const style = alertStyles[alert.type] || alertStyles.mortality;
        return (
          <div
            key={i}
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '0.6rem 0.75rem',
              borderRadius: 8,
              background: style.bg,
              borderLeft: `4px solid ${style.border}`,
              fontSize: '0.85rem',
            }}
          >
            <span>{style.icon}</span>
            <span>{alert.message}</span>
          </div>
        );
      })}
    </div>
  );
}
