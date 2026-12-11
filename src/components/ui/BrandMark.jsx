export function BrandLogo({ className = 'w-7 h-8 text-[#33450D] shrink-0' }) {
  return (
    <svg className={className} viewBox="0 0 28 32" fill="none" aria-hidden="true">
      <polygon points="14,1 26,8 26,24 14,31 2,24 2,8" fill="currentColor" />
      <path
        d="M14 7.5C10.96 7.5 8.5 9.96 8.5 13C8.5 17.12 14 23.5 14 23.5C14 23.5 19.5 17.12 19.5 13C19.5 9.96 17.04 7.5 14 7.5Z"
        fill="#FFFFFF"
      />
      <circle cx="14" cy="13" r="2.3" fill="currentColor" />
    </svg>
  );
}
