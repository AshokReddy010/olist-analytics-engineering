/** Brand mark: a parcel seen from above with a delivery route crossing it. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 34 34" aria-hidden="true">
      <rect x="1" y="1" width="32" height="32" rx="8" fill="#1c3553" />
      <path d="M9 11.5 17 7l8 4.5v11L17 27l-8-4.5z" fill="none" stroke="#8fb4d3" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M9 11.5 17 16l8-4.5M17 16v11" fill="none" stroke="#8fb4d3" strokeWidth="1.6" strokeLinejoin="round" opacity=".55" />
      <path d="M4.5 22.5C9 21 12 18.5 17 16s9-3.5 12.5-6" fill="none" stroke="#ebb04a" strokeWidth="2" strokeLinecap="round" />
      <circle cx="29.5" cy="10" r="2" fill="#ebb04a" />
    </svg>
  );
}
