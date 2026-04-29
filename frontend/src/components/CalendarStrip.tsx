import { useMemo } from 'react';

interface CalendarStripProps {
  selectedDate: string; // YYYY-MM-DD
  entryDates: Set<string>; // dates that have entries
  onSelectDate: (date: string) => void;
}

function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function CalendarStrip({ selectedDate, entryDates, onSelectDate }: CalendarStripProps) {
  const days = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const result: { date: string; dayLabel: string; dayNum: number; isToday: boolean }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const dateStr = toYMD(d);
      result.push({
        date: dateStr,
        dayLabel: DAY_LABELS[d.getDay()],
        dayNum: d.getDate(),
        isToday: i === 0,
      });
    }
    return result;
  }, []);

  const today = toYMD(new Date());
  // Is the selected date outside the 14-day strip?
  const isBackdated = selectedDate < days[0].date;

  return (
    <div>
      {/* 14-day strip */}
      <div
        role="group"
        aria-label="Last 14 days calendar"
        style={{
          display: 'flex',
          gap: 6,
          overflowX: 'auto',
          padding: '8px 4px 4px',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        {days.map((day) => {
          const hasEntry = entryDates.has(day.date);
          const isSelected = day.date === selectedDate;

          let bgColor = hasEntry ? '#4caf50' : '#ff7043';
          if (isSelected) bgColor = '#1565c0';

          return (
            <button
              key={day.date}
              onClick={() => onSelectDate(day.date)}
              aria-label={`${day.dayLabel} ${day.dayNum}${hasEntry ? ', entry recorded' : ', no entry'}${day.isToday ? ', today' : ''}`}
              aria-pressed={isSelected}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: 44,
                minHeight: 44,
                width: 48,
                height: 56,
                borderRadius: 10,
                border: isSelected ? '2px solid #0d47a1' : '2px solid transparent',
                background: bgColor,
                color: '#fff',
                cursor: 'pointer',
                flexShrink: 0,
                padding: 2,
                fontSize: '0.7rem',
                fontWeight: isSelected ? 700 : 500,
              }}
            >
              <span style={{ fontSize: '0.6rem', opacity: 0.9 }}>{day.dayLabel}</span>
              <span style={{ fontSize: '1rem', fontWeight: 700 }}>{day.dayNum}</span>
              {day.isToday && <span style={{ fontSize: '0.5rem' }}>Today</span>}
            </button>
          );
        })}
      </div>

      {/* Manual date input for backdated entries */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '4px 4px 0' }}>
        <label
          htmlFor="manual-date-input"
          style={{ fontSize: '0.72rem', color: '#888', whiteSpace: 'nowrap' }}
        >
          {isBackdated ? '📅 Backdated:' : '📅 Or pick date:'}
        </label>
        <input
          id="manual-date-input"
          type="date"
          value={selectedDate}
          max={today}
          onChange={(e) => { if (e.target.value) onSelectDate(e.target.value); }}
          style={{
            flex: 1,
            fontSize: '0.8rem',
            padding: '4px 6px',
            borderRadius: 6,
            border: isBackdated ? '1px solid #1565c0' : '1px solid #ccc',
            background: isBackdated ? '#e3f2fd' : '#fff',
            minHeight: 32,
            color: '#222',
          }}
        />
      </div>
    </div>
  );
}
