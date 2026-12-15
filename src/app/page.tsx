"use client";

import { useState } from "react";
import {
  CarFront, Compass, Map, MapPin, Play, Pause, RotateCcw, Route,
  Layers3, LocateFixed, ChevronRight, Bike, BusFront, Footprints,
  Navigation2, Search, SlidersHorizontal, Sparkles, ArrowUpRight,
  Clock3, MoreHorizontal, Volume2
} from "lucide-react";

const steps = [
  { icon: "↑", title: "Lurus di Jl. Jenderal Sudirman", distance: "2,9 km" },
  { icon: "↱", title: "Belok kanan ke Jl. M.H. Thamrin", distance: "1,4 km" },
  { icon: "↑", title: "Lurus menuju Monas", distance: "0,5 km" },
];

export default function HomePage() {
  const [origin, setOrigin] = useState("Stasiun Sudirman, Jakarta");
  const [destination, setDestination] = useState("Monumen Nasional (Monas)");
  const [mode, setMode] = useState("car");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState("1×");
  const [progress, setProgress] = useState(17);
  const [notice, setNotice] = useState("Pratinjau simulasi · data peta belum terhubung");

  const start = () => {
    setPlaying(true);
    setNotice("Mode demo aktif · integrasi peta dan imagery diperlukan untuk simulasi nyata");
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="ROADSIM home">
          <span className="brand-mark"><Navigation2 size={19} strokeWidth={2.4} /></span>
          <span>ROADSIM</span>
        </a>
        <nav className="main-nav" aria-label="Navigasi utama">
          <a className="nav-item"><Map size={16} /> Peta</a>
          <a className="nav-item active"><Route size={16} /> Simulasi</a>
          <a className="nav-item"><Layers3 size={16} /> Eksplorasi 3D</a>
        </nav>
        <div className="header-actions">
          <button className="icon-button" aria-label="Pengaturan"><SlidersHorizontal size={17} /></button>
          <button className="avatar" aria-label="Profil">R</button>
        </div>
      </header>

      <section className="workspace">
        <aside className="left-column">
          <section className="panel route-panel">
            <div className="panel-heading">
              <div><span className="eyebrow">PERJALANAN</span><h1>Rencanakan rute</h1></div>
              <button className="soft-icon" aria-label="Opsi rute"><MoreHorizontal size={19} /></button>
            </div>
            <div className="route-inputs">
              <label className="location-input">
                <span className="point-dot start" />
                <span className="field-copy"><small>DARI</small><input value={origin} onChange={e => setOrigin(e.target.value)} aria-label="Lokasi awal" /></span>
                <button className="field-action" aria-label="Cari lokasi awal"><Search size={16} /></button>
              </label>
              <div className="route-connector"><span /></div>
              <label className="location-input">
                <span className="point-dot end" />
                <span className="field-copy"><small>KE</small><input value={destination} onChange={e => setDestination(e.target.value)} aria-label="Lokasi tujuan" /></span>
                <button className="field-action" aria-label="Cari tujuan"><Search size={16} /></button>
              </label>
            </div>
            <div className="transport-label">Mode perjalanan</div>
            <div className="transport-tabs" aria-label="Mode transportasi">
              <button className={mode === "car" ? "selected" : ""} onClick={() => setMode("car")} aria-label="Mobil"><CarFront /></button>
              <button className={mode === "bike" ? "selected" : ""} onClick={() => setMode("bike")} aria-label="Motor"><Bike /></button>
              <button className={mode === "bus" ? "selected" : ""} onClick={() => setMode("bus")} aria-label="Bus"><BusFront /></button>
              <button className={mode === "walk" ? "selected" : ""} onClick={() => setMode("walk")} aria-label="Jalan kaki"><Footprints /></button>
            </div>
            <div className="section-title"><h2>Rute tersedia</h2><span>2 opsi</span></div>
            <button className="route-option chosen">
              <span className="route-choice-mark" />
              <span className="route-choice-copy"><strong>Rute tercepat</strong><span>4,8 km <i>·</i> sekitar 14 menit</span><small>Melalui Jl. Jenderal Sudirman</small></span>
              <ChevronRight size={17} />
            </button>
            <button className="route-option">
              <span className="route-choice-mark muted" />
              <span className="route-choice-copy"><strong>Rute alternatif</strong><span>5,1 km <i>·</i> sekitar 16 menit</span><small>Melalui Jl. Kebon Sirih</small></span>
              <ChevronRight size={17} />
            </button>
            <button className="primary-button" onClick={start}><Play size={15} fill="currentColor" /> Mulai simulasi</button>
          </section>

          <section className="panel detail-panel">
            <div className="section-title"><h2>Petunjuk perjalanan</h2><span>3 langkah</span></div>
            <div className="steps">
              <div className="step"><span className="step-marker green" /><div><strong>{origin || "Lokasi awal"}</strong><small>Titik keberangkatan</small></div></div>
              {steps.map(step => <div className="step" key={step.title}><span className="step-icon">{step.icon}</span><div><strong>{step.title}</strong><small>{step.distance}</small></div></div>)}
              <div className="step"><span className="step-marker red" /><div><strong>{destination || "Tujuan"}</strong><small>Titik kedatangan</small></div></div>
            </div>
          </section>
        </aside>

        <section className="viewport panel" aria-label="Pratinjau simulasi 3D">
          <div className="viewport-scene">
            <div className="scene-grid" /><div className="scene-glow glow-one" /><div className="scene-glow glow-two" />
            <div className="city-silhouette">
              <div className="tower tower-a" /><div className="tower tower-b" /><div className="tower tower-c" /><div className="tower tower-d" /><div className="tower tower-e" />
              <div className="flyover" /><div className="road"><div className="road-line" /></div><div className="road-sidewalk" />
            </div>
            <div className="map-floating-top">
              <div className="location-pill"><LocateFixed size={15} /><span><strong>Jakarta Pusat</strong><small>DKI Jakarta, Indonesia</small></span></div>
              <button className="map-control" aria-label="Kompas"><Compass size={18} /></button>
            </div>
            <div className="scene-side-controls"><button className="map-control" aria-label="Layer peta"><Layers3 size={18} /></button><button className="map-control" aria-label="Lokasi saya"><LocateFixed size={18} /></button></div>
            <div className="scene-caption"><span className="caption-dot" /> Ilustrasi 3D · bukan citra langsung</div>
            <div className="destination-float"><span className="destination-pin"><MapPin size={17} fill="currentColor" /></span><span><strong>Monumen Nasional</strong><small>Tujuan perjalanan</small></span><ArrowUpRight size={16} /></div>
          </div>
          <div className="playback-panel">
            <div className="playback-meta"><span><Sparkles size={14} /> Pratinjau perjalanan</span><span><Clock3 size={13} /> 14 menit</span></div>
            <input className="timeline" type="range" min="0" max="100" value={progress} onChange={e => setProgress(Number(e.target.value))} aria-label="Progress simulasi" style={{ "--progress": `${progress}%` } as React.CSSProperties} />
            <div className="playback-controls">
              <span className="timecode">02:36 <i>/ 14:05</i></span>
              <div className="transport-controls">
                <button className="round-control" onClick={() => setProgress(0)} aria-label="Ulangi"><RotateCcw size={16} /></button>
                <button className="play-control" onClick={() => setPlaying(!playing)} aria-label={playing ? "Jeda" : "Putar"}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
                <button className="round-control" onClick={() => setProgress(Math.min(100, progress + 10))} aria-label="Maju"><ChevronRight size={18} /></button>
              </div>
              <select value={speed} onChange={e => setSpeed(e.target.value)} aria-label="Kecepatan simulasi"><option>0.5×</option><option>1×</option><option>2×</option><option>4×</option></select>
            </div>
          </div>
        </section>

        <aside className="right-column">
          <section className="panel mini-map">
            <div className="map-header"><div><span className="eyebrow">OVERVIEW</span><strong>Peta perjalanan</strong></div><button className="soft-icon" aria-label="Perbesar peta"><ArrowUpRight size={17} /></button></div>
            <div className="map-art"><div className="map-blocks" /><svg viewBox="0 0 300 390" preserveAspectRatio="none" aria-hidden="true"><path d="M130 370 C145 310 100 275 145 230 S180 150 190 110 S200 65 220 24" className="route-halo" /><path d="M130 370 C145 310 100 275 145 230 S180 150 190 110 S200 65 220 24" className="route-stroke" /></svg><span className="map-start">●</span><span className="map-destination"><MapPin size={23} fill="currentColor" /></span><span className="map-label">MONAS</span></div>
            <div className="map-footer"><span>4,8 km</span><span>14 menit</span></div>
          </section>
          <section className="panel destination-card">
            <div className="destination-image"><div className="monas-shape" /><span className="image-label">DESTINASI</span></div>
            <div className="destination-info"><small>Tujuan perjalanan</small><strong><MapPin size={15} /> {destination || "Pilih tujuan"}</strong><span>Jakarta Pusat, Indonesia</span></div>
          </section>
          <section className="coverage-note"><span className="coverage-icon"><Layers3 size={16} /></span><p><strong>Cakupan visual</strong>Simulasi 3D dunia nyata akan tersedia setelah penyedia peta terhubung.</p></section>
        </aside>
      </section>
      <footer className="statusbar"><span><span className="status-led" /> {notice}</span><span>ROADSIM 1.0</span></footer>
    </main>
  );
}
