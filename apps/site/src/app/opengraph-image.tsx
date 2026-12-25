import { ImageResponse } from 'next/og';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'Workhuddle: everything your team needs to move forward';

export default function Image() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: 80,
        background: '#0b0d12',
        color: '#f4f6fa',
      }}
    >
      <div style={{ display: 'flex', fontSize: 40, color: '#b6ff3b' }}>Workhuddle</div>
      <div style={{ display: 'flex', fontSize: 84, marginTop: 24 }}>Everything your team needs to move forward.</div>
    </div>,
    size,
  );
}
