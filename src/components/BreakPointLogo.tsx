interface BreakPointLogoProps {
  size?: number;
  className?: string;
}

export const BREAKPOINT_LOGO_SRC =
  '/assets/aistudio/WhatsApp_Image_2026-12-11_at_00.30.59_13aee7a6.jpeg';

/**
 * BreakPoint App Logo:
 * Glossy black glass rounded tile with BreakPoint chart-ribbon "B" mark and lime accent orb.
 */
export function BreakPointLogo({ size = 44, className = '' }: BreakPointLogoProps) {
  return (
    <img
      src={BREAKPOINT_LOGO_SRC}
      alt="BreakPoint Logo"
      width={size}
      height={size}
      draggable={false}
      data-no-context-menu
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      className={`bp-logo-fade shrink-0 rounded-[22%] bg-black object-cover select-none ${className}`}
    />
  );
}
