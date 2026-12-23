import React from 'react';

export function FacebookIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
      <circle cx="18" cy="18" r="18" fill="#1877F2" />
      <path
        d="M23.6 23.2l.8-5.2h-5v-3.4c0-1.4.7-2.8 2.9-2.8h2.3V7.4s-2.1-.4-4-.4c-4.1 0-6.8 2.5-6.8 7v4H9.2v5.2h4.6V35.8c.9.1 1.9.2 2.8.2 1 0 1.9-.1 2.8-.2V23.2h4.2z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function InstagramIcon({ className = 'w-6 h-6' }: { className?: string }) {
  const id = React.useId();
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#F58529" />
          <stop offset="30%" stopColor="#DD2A7B" />
          <stop offset="65%" stopColor="#8134AF" />
          <stop offset="100%" stopColor="#515BD4" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="10" fill={`url(#${id})`} />
      <rect
        x="7.5"
        y="7.5"
        width="21"
        height="21"
        rx="6"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.4"
      />
      <circle cx="18" cy="18" r="5" fill="none" stroke="#FFFFFF" strokeWidth="2.4" />
      <circle cx="24.4" cy="11.6" r="1.5" fill="#FFFFFF" />
    </svg>
  );
}

export function TikTokIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
      <rect width="36" height="36" rx="10" fill="#0F0F12" />
      <path
        d="M22.4 8h-3.2v13.2a2.8 2.8 0 11-2-2.7v-3.3a6.1 6.1 0 105.2 6V14.7c1.4 1 3.1 1.6 4.9 1.6v-3.2c-2.6-.1-4.8-2.3-4.9-5.1z"
        fill="#25F4EE"
        transform="translate(-0.7 -0.6)"
      />
      <path
        d="M22.4 8h-3.2v13.2a2.8 2.8 0 11-2-2.7v-3.3a6.1 6.1 0 105.2 6V14.7c1.4 1 3.1 1.6 4.9 1.6v-3.2c-2.6-.1-4.8-2.3-4.9-5.1z"
        fill="#FE2C55"
        transform="translate(0.7 0.6)"
      />
      <path
        d="M22.4 8h-3.2v13.2a2.8 2.8 0 11-2-2.7v-3.3a6.1 6.1 0 105.2 6V14.7c1.4 1 3.1 1.6 4.9 1.6v-3.2c-2.6-.1-4.8-2.3-4.9-5.1z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function PlatformIcon({
  platform,
  className = 'w-6 h-6',
}: {
  platform: 'facebook' | 'instagram' | 'tiktok';
  className?: string;
}) {
  if (platform === 'instagram') return <InstagramIcon className={className} />;
  if (platform === 'tiktok') return <TikTokIcon className={className} />;
  return <FacebookIcon className={className} />;
}

export function SocialPostLogoMark({
  className = 'w-9 h-9',
  primaryColor = '#6D28D9',
  secondaryColor = '#4F46E5',
}: {
  className?: string;
  primaryColor?: string;
  secondaryColor?: string;
}) {
  const id = React.useId();
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={primaryColor} />
          <stop offset="100%" stopColor={secondaryColor} />
        </linearGradient>
      </defs>
      <rect x="4" y="13" width="40" height="30" rx="8" fill={`url(#${id})`} />
      <path d="M4 13L38 4l3 9H4z" fill="#17152B" />
      <path d="M10 11.4l5-1.3 2.2 2.9h-5l-2.2-1.6zM20 8.8l5-1.3 2.2 2.9h-5L20 8.8zM30 6.2l5-1.3 2.2 2.9h-5L30 6.2z" fill="#FFFFFF" />
      <path d="M20 21.5l12 6.8-12 6.8V21.5z" fill="#FFFFFF" />
    </svg>
  );
}

export function AppHeroLockup({
  primaryColor,
  secondaryColor,
}: {
  primaryColor: string;
  secondaryColor: string;
}) {
  return (
    <div className="relative mx-auto flex h-44 w-72 items-center justify-center select-none">
      <div className="absolute inset-4 rounded-full bg-[#F5F3FF] blur-2xl" />
      <div className="absolute left-3 top-5 -rotate-12 drop-shadow-lg transition-transform hover:scale-105">
        <FacebookIcon className="h-14 w-14" />
      </div>
      <div className="absolute top-0 drop-shadow-lg transition-transform hover:scale-105">
        <InstagramIcon className="h-14 w-14" />
      </div>
      <div className="absolute right-3 top-5 rotate-12 drop-shadow-lg transition-transform hover:scale-105">
        <TikTokIcon className="h-14 w-14" />
      </div>
      <div className="relative z-10 mt-16 -rotate-3 drop-shadow-xl">
        <SocialPostLogoMark
          className="h-24 w-24"
          primaryColor={primaryColor}
          secondaryColor={secondaryColor}
        />
      </div>
    </div>
  );
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-white p-6">
          <div className="max-w-md rounded-3xl bg-[#F5F3FF] p-6 text-center">
            <h2 className="font-display text-lg font-bold text-[#17152B]">
              Something interrupted the screen
            </h2>
            <p className="mt-2 text-sm text-[#17152B]/70 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl bg-[#6D28D9] px-5 py-3 text-sm font-semibold text-white"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
