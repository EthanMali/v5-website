import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Image as ImageIcon, Play, X } from "lucide-react";
import { Shell } from "./Shell.jsx";
import { photo, useApi } from "./lib.js";

const isVideo = (item) => item.type.startsWith("video/");

export default function Gallery() {
  const { data, error, reload } = useApi("/gallery");
  const [open, setOpen] = useState(-1);
  return (
    <Shell>
      <div className="pagehead"><h1>Gallery.</h1><p>Photos and video from the work, the builds, and everything around them.</p></div>
      {error && <div className="empty" role="alert"><p>{error.message}</p><button className="btn" onClick={reload}>Try again</button></div>}
      {data && (data.length ? (
        <ul className="gallery">
          {data.map((item, i) => (
            <li key={item.id}>
              <button onClick={() => setOpen(i)} aria-label={`Open ${isVideo(item) ? "video" : "photo"}${item.caption ? `: ${item.caption}` : ` ${i + 1}`}`}>
                {isVideo(item) ? <><video src={`${item.url}#t=0.1`} preload="metadata" muted playsInline /><Play className="play" size={40} aria-hidden /></>
                  : <img {...photo(item.url, "(max-width: 40rem) 92vw, 24rem")} alt="" loading="lazy" />}
              </button>
              {item.caption && <p>{item.caption}</p>}
            </li>
          ))}
        </ul>
      ) : <div className="empty"><ImageIcon size={34} strokeWidth={1.3} aria-hidden /><h2>Gallery ready.</h2><p>Photos and video will appear here.</p></div>)}
      {data?.[open] && <Viewer items={data} index={open} go={setOpen} />}
    </Shell>
  );
}

function Viewer({ items, index, go }) {
  const box = useRef(null);
  const item = items[index];
  useEffect(() => { box.current.showModal(); }, []);
  const step = (by) => go((index + by + items.length) % items.length);
  const from = useRef(null);
  const swipe = {
    onTouchStart: (e) => { from.current = e.touches.length === 1 && e.target.tagName === "IMG" ? e.touches[0] : null; },
    onTouchEnd: (e) => {
      if (!from.current || items.length < 2) return;
      const dx = e.changedTouches[0].clientX - from.current.clientX, dy = e.changedTouches[0].clientY - from.current.clientY;
      from.current = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
    },
  };
  const onKeyDown = (e) => {
    if (e.target.tagName === "VIDEO" || items.length < 2) return; // arrow keys seek inside a video
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
  };
  return (
    <dialog className="viewer" ref={box} aria-label="Gallery viewer" onClose={() => go(-1)} onKeyDown={onKeyDown} {...swipe}
      onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
      {isVideo(item) ? <video key={item.id} src={item.url} controls autoPlay playsInline />
        : <img key={item.id} {...photo(item.url, "96vw")} alt={item.caption || `Gallery photo ${index + 1}`} />}
      <div className="bar">
        <p>{item.caption}</p>
        {items.length > 1 && <>
          <button className="btn" onClick={() => step(-1)} aria-label="Previous"><ChevronLeft size={20} aria-hidden /></button>
          <button className="btn" onClick={() => step(1)} aria-label="Next"><ChevronRight size={20} aria-hidden /></button>
        </>}
        <button className="btn" onClick={() => box.current.close()} aria-label="Close"><X size={20} aria-hidden /></button>
      </div>
    </dialog>
  );
}
