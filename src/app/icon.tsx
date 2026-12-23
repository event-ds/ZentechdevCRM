import { ImageResponse } from "next/og";

// ZenTechDev favicon: white C-chevron (zentechdev.embarko.app logo) mark on olive black,
// matching public/brand/logo-mark.png and the sidebar logo.
export const runtime = "edge";
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0B0F0D", borderRadius: 6 }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 5.5A9 9 0 1 0 20 18.5" />
          <path d="M13.5 8.5 17 12l-3.5 3.5" />
        </svg>
      </div>
    ),
    { ...size },
  );
}
