import { DEFAULT_BRAND_LOGO } from "@/lib/types";

interface BrandProps {
  logo: string | null;
  compact?: boolean;
  subtitle?: boolean;
}

export default function Brand({ logo, compact = false, subtitle = true }: BrandProps) {
  const src = logo || DEFAULT_BRAND_LOGO;
  return (
    <div className="brand" aria-label="PickandGo">
      <span className={`brand-logo-frame${compact ? " compact" : ""}`}>
        {/* object-fit: contain conserva las proporciones exactas del logo oficial, sin recortes ni deformaciones. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="brand-logo" src={src} alt="Logo oficial de PickandGo" />
      </span>
      <div>
        <div className="brand-word" style={compact ? { fontSize: 22 } : undefined}>PICKANDGO</div>
        {subtitle ? <div className="brand-sub">RUGBY · TABLAS · CLUBES · COMUNIDAD</div> : null}
      </div>
    </div>
  );
}
