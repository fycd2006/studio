/**
 * LOGO 的向量版，照 public/logo.png 描的。原檔 1.17 MB，啟動畫面等不起。
 * 各部位的 class 給 globals.css 的 .app-splash 做動畫用，單獨使用時是靜止的。
 */
export function LogoMark({ className, id }: { className?: string; id: string }) {
  const fill = `url(#${id})`;
  return (
    <svg viewBox="116 56 1590 1590" className={className} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={id} gradientUnits="userSpaceOnUse" cx="1300" cy="880" r="1220">
          <stop stopColor="#f9b515" />
          <stop offset=".5" stopColor="#fb8a22" />
          <stop offset="1" stopColor="#ff472b" />
        </radialGradient>
      </defs>
      <circle className="logo-disc" cx="911" cy="851" r="795" fill={fill} />
      <path
        className="logo-ring"
        fill="#fff"
        d="M1250 706A490 500 0 0 0 760 205C430 205 215 500 215 850C215 1240 520 1557 911 1557C1310 1557 1600 1240 1602 925A243 243 0 0 0 1360 681Q1305 681 1250 706Z"
      />
      <ellipse className="logo-part" cx="762" cy="700" rx="390" ry="400" fill={fill} />
      <circle className="logo-part" cx="1358" cy="926" r="150" fill={fill} />
      <path
        className="logo-part"
        fill={fill}
        d="M1133 1020C1165 1085 1200 1115 1255 1145C1335 1190 1340 1285 1280 1340C1170 1430 1040 1465 911 1465C820 1465 740 1445 670 1415C565 1365 570 1200 715 1190C890 1200 1020 1140 1133 1020Z"
      />
      <g transform="rotate(-35 436 1143)">
        <ellipse className="logo-part" cx="436" cy="1143" rx="95" ry="122" fill={fill} />
      </g>
    </svg>
  );
}
