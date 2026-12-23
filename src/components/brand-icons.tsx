// Small marks for the services Beyond connects to. Used by the dashboard and the site.
import type { ReactNode } from "react";

const svg = (children: ReactNode, viewBox = "0 0 24 24") => <svg viewBox={viewBox} aria-hidden="true">{children}</svg>;
const letter = (ch: string, bg: string, fg = "#fff") => svg(<><rect width="24" height="24" rx="6" fill={bg} /><text x="12" y="16.8" textAnchor="middle" fontSize="13" fontWeight="800" fontFamily="inherit" fill={fg}>{ch}</text></>);
const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const handset = "M6.6 3.5h2.6l1.4 3.7-1.8 1.3a11.5 11.5 0 0 0 5.7 5.7l1.3-1.8 3.7 1.4v2.6a2 2 0 0 1-2.2 2A16 16 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z";

export const BRAND: Record<string, ReactNode> = {
  web: svg(<g {...line}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></g>),
  whatsapp: svg(<><path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z" /><path fill="#fff" d="M9.1 7.2c-.2-.5-.4-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.1 1.1-1.1 2.6s1.1 3 1.3 3.2c.2.2 2.2 3.5 5.4 4.7 2.7 1 3.2.8 3.8.8.6-.1 1.9-.8 2.1-1.5.3-.7.3-1.4.2-1.5-.1-.1-.3-.2-.6-.4l-2-1c-.3-.1-.5-.2-.7.2l-.9 1.1c-.2.2-.3.2-.6.1-.3-.2-1.3-.5-2.5-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.5-.5.3-.5v-.5z" /></>),
  instagram: svg(<><defs><linearGradient id="ig" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#FEDA75" /><stop offset=".35" stopColor="#FA7E1E" /><stop offset=".6" stopColor="#D62976" /><stop offset="1" stopColor="#4F5BD5" /></linearGradient></defs><rect x="2" y="2" width="20" height="20" rx="6" fill="url(#ig)" /><g fill="none" stroke="#fff" strokeWidth="1.7"><rect x="5.7" y="5.7" width="12.6" height="12.6" rx="3.8" /><circle cx="12" cy="12" r="3" /></g><circle cx="15.7" cy="8.3" r=".95" fill="#fff" /></>),
  messenger: svg(<><defs><linearGradient id="fb" x1=".2" y1="1" x2=".8" y2="0"><stop offset="0" stopColor="#0A7CFF" /><stop offset=".6" stopColor="#A033FF" /><stop offset="1" stopColor="#FF5280" /></linearGradient></defs><path fill="url(#fb)" d="M12 2C6.3 2 2 6.2 2 11.7c0 2.9 1.2 5.4 3.1 7.1V22l2.9-1.6c1.2.4 2.6.6 4 .6 5.700 0 10-4.200 10-9.300S17.700 2 12 2z" /><path fill="#fff" d="M6.500 14.300 9.400 9.700l3 2.200 3.300-2.200 1.800-.1-2.900 4.700-3-2.300-3.300 2.300z" /></>),
  slack: svg(<><rect x="2" y="9" width="9.300" height="3.400" rx="1.700" fill="#36C5F0" /><rect x="12.300" y="2" width="3.400" height="9.300" rx="1.700" fill="#2EB67D" /><rect x="12.700" y="12" width="9.300" height="3.400" rx="1.700" fill="#ECB22E" /><rect x="8.600" y="12.700" width="3.400" height="9.300" rx="1.700" fill="#E01E5A" /></>),
  telegram: svg(<><circle cx="12" cy="12" r="10" fill="#2AABEE" /><path fill="#fff" d="m6.600 11.800 9.700-3.900c.5-.2.900.1.700.8l-1.600 7.700c-.1.500-.5.700-.9.400l-2.500-1.800-1.200 1.200c-.2.200-.4.200-.4-.1l.2-2.400 4.400-4c.200-.2 0-.3-.3-.1l-5.400 3.400-2.300-.7c-.5-.2-.5-.4-.4-.5z" /></>),
  email: svg(<g {...line}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7.500 8 6 8-6" /></g>),
  voice: svg(<path d={handset} {...line} />),
  sms: svg(<g {...line}><path d="M21 11.500a8 8 0 0 1-11.700 7L4 20l1.500-4.800A8 8 0 1 1 21 11.500z" /><path d="M9 11.500h.01M13 11.500h.01M17 11.500h.01" /></g>),
  api: svg(<g {...line}><path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.500 5l-3 14" /></g>),
  google_calendar: svg(<><path fill="#fff" d="M6 6h12v12H6z" /><path fill="#4285F4" d="M18 2H6a4 4 0 0 0-4 4v0h4.200V6H18z" /><path fill="#34A853" d="M6 22h12v-4.200H6z" /><path fill="#188038" d="M2 18a4 4 0 0 0 4 4v-4.200H2z" /><path fill="#0B57D0" d="M2 6h4.200v12H2z" /><path fill="#FBBC04" d="M17.800 6H22v12h-4.200z" /><path fill="#1967D2" d="M17.800 2H18a4 4 0 0 1 4 4h-4.200z" /><path fill="#EA4335" d="M18 22l4-4h-4z" /><text x="12" y="15.300" textAnchor="middle" fontSize="8.500" fontWeight="700" fontFamily="inherit" fill="#1A73E8">31</text></>),
  google_meet: svg(<><path fill="#00832D" d="m13.600 12 2.300 2.700 3.100 2 .5-4.700-.5-4.600-3.200 1.800z" /><path fill="#0066DA" d="M2 15.500V19c0 .8.700 1.500 1.500 1.500H7l.7-2.600-.7-2.400-2.500-.7z" /><path fill="#E94235" d="M7 3.500 2 8.500l2.600.8L7 8.500l.7-2.300z" /><path fill="#2684FC" d="M2 8.500h5v7H2z" /><path fill="#00AC47" d="m21 5.700-3 2.500v7.900l3 2.500c.5.400 1 .1 1-.5V6.200c0-.6-.6-.9-1-.5zM13.600 12v3.500H7v5h9.500c.800 0 1.500-.7 1.500-1.500v-2.900z" /><path fill="#FFBA00" d="M16.500 3.500H7v5h6.600V12L18 8.300V5c0-.8-.7-1.500-1.500-1.500z" /></>),
  calendly: letter("C", "#006BFF"), stripe: letter("S", "#635BFF"), shopify: letter("S", "#5E8E3E"), zendesk: letter("Z", "#03363D"), freshdesk: letter("F", "#0B8A6A"), hubspot: letter("H", "#FF5C35"),
  salesforce: letter("S", "#00A1E0"), intercom: letter("I", "#1F1F1F"), zoho: letter("Z", "#E42527"), gorgias: letter("G", "#1C1C1C"), helpscout: letter("H", "#1292EE"), odoo: letter("O", "#714B67"), notion: letter("N", "#111"),
  custom_http: svg(<g {...line}><path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.500 5l-3 14" /></g>),
  mcp: svg(<g {...line}><circle cx="6" cy="6" r="2.500" /><circle cx="18" cy="6" r="2.500" /><circle cx="12" cy="18" r="2.500" /><path d="M8.500 6h7M7.200 8.200l3.600 7.500M16.800 8.200l-3.600 7.500" /></g>),
  meta: svg(<path d="M4 15.500C4 11 6 7.500 8.500 7.500c3 0 4.500 9 7.500 9 2 0 4-1 4-3.500 0-3.500-1.700-5.500-3.700-5.500-3 0-4.700 9-8.300 9-2.300 0-4-.3-4-1z" fill="none" stroke="#0866FF" strokeWidth="2.200" strokeLinecap="round" />),
};
export function BrandIcon({ name, className = "app-ic" }: { name: string; className?: string }) {
  return <span className={className}>{BRAND[name] || BRAND.custom_http}</span>;
}
