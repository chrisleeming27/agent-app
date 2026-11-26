export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" role="img" aria-label="Know My Home">
      <path d="M0 0 H72 V54 L54 72 H0 Z" fill="#2f4a3c" />
      <path d="M54 54 H72 L54 72 Z" fill="#ad8a4e" />
    </svg>
  );
}
