import { motion } from 'motion/react';
import { COPY } from '../i18n/translations';
import { Language } from '../utils/formatters';
import { BreakPointLogo } from './BreakPointLogo';

interface SplashScreenProps {
  language: Language;
  onDismiss: () => void;
}

export function SplashScreen({ language, onDismiss }: SplashScreenProps) {
  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
      onClick={onDismiss}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onDismiss();
      }}
      aria-label="BreakPoint Splash Screen"
      className="fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-[#0B0B0E] px-6 text-center text-white select-none"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center"
      >
        <BreakPointLogo size={88} />
        <h1 className="mt-5 text-[28px] font-bold tracking-tight text-white">
          BreakPoint
        </h1>
        <p className="mt-2 max-w-xs text-[13px] font-normal text-zinc-400">
          {COPY[language].tagline}
        </p>
      </motion.div>
    </motion.div>
  );
}
