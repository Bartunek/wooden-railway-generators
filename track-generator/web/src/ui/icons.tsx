/** Line icons drawn on a 20 unit grid. Decorative: the text next to them carries the meaning. */
import type { ReactNode } from "react";

const PATHS = {
  match: <><circle cx="10" cy="10" r="7.2" /><circle cx="10" cy="10" r="2.6" fill="currentColor" stroke="none" /></>,
  near: <><path d="M4 10h8M9 6.5 12.5 10 9 13.5M15.5 5v10" /></>,
  ok: <path d="m4.5 10.5 3.6 3.6 7.4-8.2" />,
  warn: <><path d="M10 3.2 17.6 16.4H2.4z" /><path d="M10 8v4M10 14.2v.2" /></>,
  bad: <><path d="M6.6 2.8h6.8l3.8 3.8v6.8l-3.8 3.8H6.6l-3.8-3.8V6.6z" /><path d="m7.4 7.4 5.2 5.2m0-5.2-5.2 5.2" /></>,
  undo: <path d="M7.5 4 3.8 7.7l3.7 3.7M4 7.7h7.7a4.3 4.3 0 0 1 0 8.6H8" />,
  redo: <path d="m12.5 4 3.7 3.7-3.7 3.7M16 7.7H8.300a4.300 4.300 0 0 0 0 8.600H12" />,
  open: <path d="M2.800 15.500v-11h5l1.700 2h7.700v9z" />,
  save: <path d="M10 3v9m-3.600-3.400L10 12.200l3.600-3.600M3.500 13.500V17h13v-3.500" />,
  picture: <><path d="M2.800 6h3.400l1.400-2h4.800l1.400 2h3.400v10H2.800z" /><circle cx="10" cy="10.800" r="2.800" /></>,
  export: <><path d="M3.300 6.600 10 3l6.700 3.600v6.800L10 17l-6.700-3.600z" /><path d="M3.300 6.600 10 10.200l6.700-3.600M10 10.200V17" /></>,
  plus: <path d="M10 4v12M4 10h12" />,
  copy: <><path d="M7 7h9v9H7z" /><path d="M4 12.500V4h8.500" /></>,
  bin: <path d="M4 5.800h12M8 5.500V3.700h4v1.800M5.500 6l.8 10.500h7.400L14.500 6M8.500 9v4.500m3-4.500v4.500" />,
  left: <path d="M12 4.500 6.500 10l5.500 5.500" />,
  right: <path d="M8 4.500 13.500 10 8 15.500" />,
  close: <path d="m5 5 10 10M15 5 5 15" />,
  reset: <path d="M5.200 6.500A6.200 6.200 0 1 1 3.800 11M5 3v3.700h3.700" />,
  eye: <><path d="M2.500 10S5.200 5 10 5s7.500 5 7.500 5-2.700 5-7.500 5-7.500-5-7.500-5z" /><circle cx="10" cy="10" r="2.200" /></>,
  hide: <path d="M3 3l14 14M8 5.200A8 8 0 0 1 10 5c4.800 0 7.500 5 7.500 5a13 13 0 0 1-2 2.600M12.500 14.500A7.500 7.500 0 0 1 10 15c-4.800 0-7.500-5-7.500-5a13 13 0 0 1 3-3.400" />,
  only: <><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" /><circle cx="10" cy="10" r="2.500" /></>,
  chevron: <path d="m5.500 8 4.500 4.500L14.500 8" />,
  ruler: <path d="M2.500 13 13 2.500 17.500 7 7 17.500zM6 9.500l1.700 1.700M8.500 7l2.500 2.500M11 4.500l1.700 1.700" />,
  link: <path d="M8 5H4v11h11v-4M11 4h5v5M16 4l-7.500 7.500" />,
  fit: <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" />,
  pieces: <path d="M2.500 7.500h9v5h-9zM11.500 9h2.200a1.800 1.800 0 1 1 0 2h-2.200" />,
  turn: <path d="M4 7.500h10.500M11.500 4.500l3 3-3 3M16 12.500H5.500M8.500 9.500l-3 3 3 3" />,
  file: <path d="M5 2.800h6.500L15.500 7v10.200H5zM11.300 3v4.200h4" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {PATHS[name]}
  </svg>
);
