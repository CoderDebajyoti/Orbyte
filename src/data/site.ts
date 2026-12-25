export interface NavItem {
  label: string;
  href: string;
  isPlaceholder?: boolean;
}

export interface CategoryItem {
  name: string;
  slug: string;
  href: string;
}

export type SocialPlatform = 'github' | 'linkedin' | 'instagram' | 'x';

export interface SocialProfile {
  platform: SocialPlatform;
  label: string;
  url: string;
}

/**
 * Central site configuration for Das Tech Notes.
 * TODO (Debajyoti):
 * 1. Replace `portfolioUrl` with your live portfolio URL and set `portfolioUrlConfigured` to `true`.
 * 2. Add your `https://` profile URLs in `SOCIAL_LINKS` when ready (unconfigured links stay hidden).
 */
export const SITE = {
  name: 'Das Tech Notes',
  author: 'Debajyoti Das',
  authorRole: 'Creator & Editor',
  creatorBio:
    'Exploring technology, building software, and sharing interesting developments in the world of technology.',
  tagline: 'Technology, Explained. Developments, Decoded.',
  heroSupport:
    'Exploring important technology developments, research and innovation.',
  sidebarHeading: 'About Das Tech Notes',
  sidebarDescription:
    'A technology publication covering important developments from India and around the world, including AI, robotics, cybersecurity, software engineering, and emerging innovations.',
  description:
    'Das Tech Notes is a personal technology publication by Debajyoti Das covering AI, robotics, cybersecurity, software engineering, cloud infrastructure, semiconductors, space technology, and Indian and global tech developments.',
  portfolioUrl: '#portfolio-placeholder',
  portfolioUrlConfigured: false,
  aiDisclosureText:
    'AI-assisted content. Sources and references are provided for verification.',
  locale: 'en-IN',
} as const;

export const TECHNOLOGY_CATEGORIES: CategoryItem[] = [
  {
    name: 'AI & Machine Learning',
    slug: 'ai-machine-learning',
    href: '/#latest-articles',
  },
  {
    name: 'Robotics & Drones',
    slug: 'robotics-drones',
    href: '/#latest-articles',
  },
  {
    name: 'Cybersecurity',
    slug: 'cybersecurity',
    href: '/#latest-articles',
  },
  {
    name: 'Software Engineering',
    slug: 'software-engineering',
    href: '/#latest-articles',
  },
  {
    name: 'Cloud & DevOps',
    slug: 'cloud-devops',
    href: '/#latest-articles',
  },
  {
    name: 'Space & Research',
    slug: 'space-research',
    href: '/#latest-articles',
  },
  {
    name: 'Semiconductors & Hardware',
    slug: 'semiconductors-hardware',
    href: '/#featured-article',
  },
  {
    name: 'Startups & Innovation',
    slug: 'startups-innovation',
    href: '/#latest-articles',
  },
];

export const SOCIAL_LINKS: SocialProfile[] = [
  {
    platform: 'github',
    label: 'GitHub',
    url: 'https://github.com/CoderDebajyoti',
  },
  {
    platform: 'linkedin',
    label: 'LinkedIn',
    url: 'https://linkedin.com/in/coder-debajyoti-das',
  },
  {
    platform: 'instagram',
    label: 'Instagram',
    url: 'https://www.instagram.com/dbo.zoti/',
  },
  {
    platform: 'x',
    label: 'X',
    url: 'https://x.com/yourdebo_475',
  },
];

export function isConfiguredExternalUrl(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
}
