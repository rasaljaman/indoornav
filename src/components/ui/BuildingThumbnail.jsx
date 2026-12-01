// A generic building illustration for venues without a published photograph.
const palettes = {
  college: ['#ddedff', '#7ab1df', '#f4ecdc'],
  hospital: ['#d9f3ed', '#80b5b3', '#ecf5f4'],
  mall: ['#f7e9df', '#c19983', '#f8e9db'],
  other: ['#e6ecff', '#95a8d4', '#eef0f7'],
};

export default function BuildingThumbnail({ type = 'other' }) {
  const [sky, side, front] = palettes[type] || palettes.other;
  return (
    <svg aria-hidden="true" className="building-thumb" viewBox="0 0 72 60" fill="none">
      <rect width="72" height="60" rx="9" fill={sky} />
      <path d="M0 43 72 30v30H0Z" fill="#c0d6bc" />
      <path d="m4 48 41 6 22-14-40-5Z" fill="#9eb6aa" />
      <path d="m10 24 29 4v21l-29-5Z" fill={front} />
      <path d="m39 28 21-12v21L39 49Z" fill={side} />
      <path d="m9 23 22-12 30 4-22 13Z" fill="#fafcff" />
      {[0,1,2].map(row => <g key={row} opacity=".88">
        <path d={`m13 ${27+row*6} 23 3v3l-23-3Z`} fill="#7399b4" />
        <path d={`m42 ${29+row*5} 15-8v2.6l-15 8Z`} fill="#457699" />
      </g>)}
      <path d="m16 25 2 .3v20l-2-.3zm9 1.4 2 .2v20l-2-.2zm7 .8 2 .3v20l-2-.3z" fill={front}/>
      <path d="M6 45v6m55-13v5m5-7v6" stroke="#799675" strokeWidth="1.5"/>
      <g fill="#77a982"><ellipse cx="6" cy="43" rx="3.5" ry="5" /><ellipse cx="61" cy="35" rx="3" ry="5" /><ellipse cx="66" cy="34" rx="2.5" ry="4" /></g>
    </svg>
  );
}
