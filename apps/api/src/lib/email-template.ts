export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One layout for every transactional email. Inline styles only: mail clients ignore stylesheets. */
export function layout(
  heading: string,
  intro: string,
  action?: { label: string; url: string },
  outro?: string,
  /** Phase 8B: a small link under the message, for "stop these emails". */
  footer?: { label: string; url: string },
) {
  const text = [
    heading,
    '',
    intro,
    action ? `\n${action.label}: ${action.url}` : '',
    outro ? `\n${outro}` : '',
    footer ? `\n${footer.label}: ${footer.url}` : '',
  ]
    .join('\n')
    .trim();
  const html = `<div style="font-family:Inter,system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#171B15">
<p style="margin:0 0 20px;font-weight:800;font-size:18px;letter-spacing:-0.01em">Workhuddle</p>
<h1 style="font-size:20px;margin:0 0 16px">${esc(heading)}</h1>
<p style="line-height:1.5">${esc(intro)}</p>
${action ? `<p><a href="${esc(action.url)}" style="display:inline-block;background:#B6FF3B;color:#0B0D12;font-weight:700;padding:10px 16px;border:2px solid #0B0D12;border-radius:8px;box-shadow:3px 3px 0 #0B0D12;text-decoration:none">${esc(action.label)}</a></p><p style="font-size:13px;color:#535B50;word-break:break-all">${esc(action.url)}</p>` : ''}
${outro ? `<p style="font-size:13px;color:#535B50;line-height:1.5">${esc(outro)}</p>` : ''}
${footer ? `<p style="font-size:12px;color:#535B50"><a href="${esc(footer.url)}" style="color:#535B50">${esc(footer.label)}</a></p>` : ''}
</div>`;
  return { text, html };
}
