export const WEB_URL =
  process.env.NEXT_PUBLIC_WEB_URL || 'https://linkora-socials.vercel.app'

// Direct artifact link: EAS build pages sit behind the account console and
// signed artifact URLs expire, so prefer a Vercel env var once one is set.
export const APK_URL =
  process.env.NEXT_PUBLIC_APK_URL ||
  'https://expo.dev/artifacts/eas/0BBF4LyT28P_GDXwACOtHzN-hyeo8KPyfjIWAQniWWg.apk'

export const CONTACT_EMAIL = 'team@linkora.social'

// Stellar Hacks: Full Orbit — live Soroban tipping primitive (testnet).
export const CONTRACT_ID =
  process.env.NEXT_PUBLIC_LINKORA_SOCIAL_CONTRACT_ID ||
  'CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU'
export const CONTRACT_URL = `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`
export const REGISTRY_CONTRACT_URL =
  'https://testnet.rgstry.xyz/contracts/unverified/linkora-social'
export const REGISTRY_WASM_URL =
  'https://testnet.rgstry.xyz/wasms/unverified/linkora-social/v/0.1.0'
export const GITHUB_URL = 'https://github.com/The3Guild/Linkora-social'

export function externalProps(href: string) {
  const isMailto = href.startsWith('mailto:')
  return isMailto
    ? {}
    : { target: '_blank' as const, rel: 'noreferrer' as const }
}
