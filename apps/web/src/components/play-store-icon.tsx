/** The Google Play triangle (four colours), small enough for the footer. */
export function PlayStoreIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false">
      <path fill="#00d2ff" d="M47 24c-6 6-9 16-9 29v406c0 13 3 23 9 29l2 2 227-227v-5L49 22z" />
      <path fill="#ffce00" d="m351 306-75-75v-5l75-75 2 1 90 51c26 14 26 38 0 52l-90 50z" />
      <path fill="#f23a4f" d="m353 305-77-77L47 457c9 9 22 10 38 1l268-153" />
      <path fill="#00e676" d="M353 151 85 -1C69-10 56-9 47 0l229 228z" />
    </svg>
  );
}
