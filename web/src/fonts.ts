import { Geist, Geist_Mono } from 'next/font/google';

// next/font downloads these at build time and serves them from this site, so a fan's
// browser never asks Google for anything.
export const sans = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
export const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });
