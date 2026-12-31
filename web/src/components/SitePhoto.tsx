import { useState } from 'react';

/**
 * Photo from the site walk, served from /site/<name>.jpg. Photos are kept out of
 * the public repo, so the component renders nothing when the file is absent.
 */
export function SitePhoto({ name, caption, height = 120 }: { name: string; caption: string; height?: number }) {
  const [ok, setOk] = useState(true);
  const [open, setOpen] = useState(false);
  if (!ok) return null;
  return (
    <>
      <figure style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 4, cursor: 'zoom-in' }} onClick={() => setOpen(true)}>
        <img src={`/site/${name}.jpg`} alt={caption} onError={() => setOk(false)} loading="lazy"
          style={{ width: '100%', height, objectFit: 'cover', display: 'block', border: '1px solid var(--line)' }} />
        <figcaption className="mono t3" style={{ fontSize: 9.5 }}>SITE PHOTO · {caption}</figcaption>
      </figure>
      {open && (
        <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, background: '#050A13ee', zIndex: 50, display: 'grid', placeItems: 'center', padding: 24, cursor: 'zoom-out' }}>
          <figure style={{ margin: 0, maxWidth: '92vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <img src={`/site/${name}.jpg`} alt={caption} style={{ maxWidth: '92vw', maxHeight: '84vh', objectFit: 'contain', border: '1px solid var(--line)' }} />
            <figcaption className="mono t2" style={{ fontSize: 11 }}>{caption} · click to close</figcaption>
          </figure>
        </div>
      )}
    </>
  );
}
