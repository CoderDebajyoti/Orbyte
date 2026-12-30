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

export type SocialPlatform = 'github' | 'linkedin' | 'x' | 'instagram';

export interface SocialProfile {
  platform: SocialPlatform;
  label: string;
  url: string;
}

/**
 * Central site configuration for Orbyte.
 * Add official `https://` publication profile URLs in `SOCIAL_LINKS` when configured
 * (unconfigured links remain hidden).
 */
export const SITE = {
  name: 'Orbyte',
  wordmark: 'ORBYTE',
  author: 'Debajyoti Das',
  authorRole: 'Independent Publisher',
  tagline: 'Explore what moves the future.',
  heroSupport: 'Technology, intelligence, and innovation — explored.',
  sidebarHeading: 'About Orbyte',
  sidebarDescription:
    'Orbyte explores the technologies shaping our world — from artificial intelligence and software engineering to robotics, cybersecurity, space exploration, and emerging innovations.',
  editorialHeading: 'Editorial',
  editorialDescription:
    'Independent coverage of research, engineering, and technology developments across India and the world. Edited by Debajyoti Das.',
  description:
    'Orbyte is an independent technology publication exploring artificial intelligence, software engineering, robotics, cybersecurity, space exploration, semiconductors, and emerging innovations.',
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
    url: 'https://www.linkedin.com/in/debajyoti-das-76a9aa284/',
  },
  {
    platform: 'x',
    label: 'X',
    url: 'https://x.com/db0zoti/',
  },
  {
    platform: 'instagram',
    label: 'Instagram',
    url: 'https://www.instagram.com/dbo.zoti/',
  },
];

export function isConfiguredExternalUrl(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
}
