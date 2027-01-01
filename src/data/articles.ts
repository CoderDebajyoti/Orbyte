export type ArticleCategory =
  | 'AI & Machine Learning'
  | 'Robotics & Drones'
  | 'Cybersecurity'
  | 'Software & Development'
  | 'Software Engineering'
  | 'Cloud & DevOps'
  | 'Space & Research'
  | 'Semiconductors & Hardware'
  | 'Startups & Innovation';

export type ImageSourceType =
  | 'ai-generated'
  | 'official'
  | 'licensed'
  | 'editorial-illustration'
  | 'other';

export interface ArticleSource {
  title: string;
  publisher: string;
  url: string;
  publishedAt?: string;
  displayDate?: string;
}

export interface ArticleSections {
  introduction?: string[];
  backgroundContext?: string[];
  development?: string[];
  technicalExplanation?: string[];
  whyItMatters?: string[];
  indiaGlobalImpact?: string[];
  conclusion?: string[];
}

export interface SectionDefinition {
  key: keyof ArticleSections;
  heading: string;
}

export const ARTICLE_SECTION_ORDER: SectionDefinition[] = [
  { key: 'introduction', heading: 'Introduction' },
  { key: 'backgroundContext', heading: 'Background & Context' },
  { key: 'development', heading: 'The Development' },
  { key: 'technicalExplanation', heading: 'Technical Explanation' },
  { key: 'whyItMatters', heading: 'Why It Matters' },
  {
    key: 'indiaGlobalImpact',
    heading: 'Impact on India & the Global Landscape',
  },
  { key: 'conclusion', heading: 'Conclusion' },
];

/**
 * Core Article schema designed for static Phase 2 pages and future CMS/database integration.
 */
export interface Article {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  excerpt: string;
  category: ArticleCategory;
  categorySlug: string;
  publishedAt: string; // ISO 8601 date-time string
  createdAt?: string; // Stable date for generated covers
  updatedAt?: string; // Optional ISO 8601 date-time string
  displayDate: string;
  displayTime: string;
  coverImage: string;
  coverAlt: string;
  imageSourceType?: ImageSourceType;
  imageAttribution?: string;
  featured: boolean;
  regionFocus: 'India' | 'Global';
  aiAssisted: boolean;
  isDemonstration: boolean;
  sections: ArticleSections;
  sources?: ArticleSource[];
}

export const ALL_ARTICLES: Article[] = [
  {
    id: 'demo-001',
    slug: 'sovereign-compute-and-semiconductor-infrastructure-india',
    title:
      "India's Sovereign Compute and Semiconductor Infrastructure: Architectural Notes",
    subtitle:
      'Examining how domestic GPU clusters, fabrication ecosystems, and open-weight models fit together in a resilient national AI stack.',
    excerpt:
      'A demonstration analysis examining how domestic GPU clusters, fabrication partnerships, and open-weight model ecosystems are converging to support large-scale AI engineering in India.',
    category: 'AI & Machine Learning',
    categorySlug: 'ai-machine-learning',
    publishedAt: '2026-12-20T09:30:00+05:30',
    updatedAt: '2026-12-21T11:00:00+05:30',
    displayDate: 'Dec 20, 2026',
    displayTime: '09:30 IST',
    coverImage: '/images/articles/featured-compute.svg',
    coverAlt:
      'Minimalist geometric editorial diagram representing interconnected compute nodes and silicon wafer architecture',
    imageSourceType: 'editorial-illustration',
    featured: true,
    regionFocus: 'India',
    aiAssisted: true,
    isDemonstration: true,
    sections: {
      introduction: [
        'Note: This is a demonstration dispatch created to preview the Das Tech Notes article layout and editorial structure.',
        'Building reliable artificial intelligence systems at national scale depends as much on physical compute and silicon supply chains as it does on model architectures. For engineering teams and research institutions in India, access to predictable, low-latency GPU capacity has become a foundational infrastructure concern.',
      ],
      backgroundContext: [
        'Historically, teams training or fine-tuning large models relied heavily on overseas cloud regions. While workable for early experimentation, cross-border data residency requirements, egress costs, and fluctuating accelerator availability created friction for startups, universities, and public-sector digital infrastructure.',
        'At the same time, global semiconductor supply chains remain concentrated in a small number of fabrication hubs, prompting nations to invest in domestic assembly, testing, packaging, and specialized compute clusters.',
      ],
      development: [
        'This demonstration brief outlines the architectural layers typically involved in a sovereign compute strategy: high-density accelerator clusters, high-bandwidth interconnects, regional data center power and cooling, and software stacks built around open-weight foundation models.',
        'Rather than treating hardware and model ecosystems separately, modern deployments pair domestic compute capacity with multilingual evaluation benchmarks and domain-specific fine-tuning pipelines.',
      ],
      technicalExplanation: [
        'At the cluster level, training and high-throughput inference require non-blocking network fabrics—such as RoCEv2 or InfiniBand—so gradient synchronization and tensor parallelism do not stall across nodes. Storage tiers must sustain parallel reads from distributed file systems to keep accelerators saturated.',
        'On the software side, container orchestration, standardized model serving runtimes, and quantization workflows allow smaller teams to run 7B to 70B parameter models efficiently without bespoke kernel engineering.',
      ],
      whyItMatters: [
        'Lower-cost, locally hosted compute reduces the barrier for academic labs and early-stage engineering teams to train models on regional languages, healthcare records, and agricultural telemetry while keeping sensitive datasets within domestic jurisdiction.',
      ],
      indiaGlobalImpact: [
        'For India, aligning compute availability with Digital Public Infrastructure opens practical paths for voice-first interfaces, local-language education tools, and enterprise automation. Globally, diversified compute and packaging capacity adds resilience to an otherwise tightly coupled hardware ecosystem.',
      ],
      conclusion: [
        'Long-term progress in sovereign compute will be measured not by peak hardware announcements alone, but by sustained utilization, developer tooling maturity, and the reliability of the underlying power and networking infrastructure.',
      ],
    },
    sources: [],
  },
  {
    id: 'demo-002',
    slug: 'autonomous-drone-corridors-precision-agriculture',
    title:
      'Autonomous Drone Corridors and Precision Telemetry in Agricultural Operations',
    subtitle:
      'How BVLOS flight frameworks, onboard edge vision, and fleet coordination are shaping unmanned aerial systems.',
    excerpt:
      'Sample dispatch exploring BVLOS flight regulations, onboard edge vision, and fleet coordination for large-scale crop monitoring.',
    category: 'Robotics & Drones',
    categorySlug: 'robotics-drones',
    publishedAt: '2026-12-18T14:15:00+05:30',
    displayDate: 'Dec 18, 2026',
    displayTime: '14:15 IST',
    coverImage: '/images/articles/robotics-drone.svg',
    coverAlt:
      'Editorial line illustration of an autonomous aerial telemetry grid and flight path',
    imageSourceType: 'editorial-illustration',
    featured: false,
    regionFocus: 'India',
    aiAssisted: true,
    isDemonstration: true,
    sections: {
      introduction: [
        'Note: This is a demonstration dispatch created for Phase 2 layout verification.',
        'Unmanned aerial vehicles (UAVs) are moving beyond manual visual-line-of-sight flights toward structured, repeatable corridors capable of surveying large agricultural belts and rural infrastructure.',
      ],
      backgroundContext: [
        'Early commercial drone deployments required dedicated operators for short-range missions, limiting throughput across fragmented landholdings. Scaling operations requires automated mission planning, airspace deconfliction, and reliable telemetry links.',
      ],
      development: [
        'Modern agricultural and mapping fleets combine pre-approved digital flight corridors with multispectral imaging payloads and automated battery-swap stations, enabling consistent coverage across recurring crop cycles.',
      ],
      technicalExplanation: [
        'Onboard flight controllers fuse RTK-GNSS positioning with optical flow and IMU data to maintain centimeter-level path adherence even in gusty conditions. Edge inference modules process imagery locally to flag stress zones or obstacle intrusions before transmitting compressed summaries over cellular or long-range RF links.',
      ],
      whyItMatters: [
        'Targeted input application—delivering water or nutrients only where crop health indicators warrant it—reduces waste and lowers operational costs for agricultural cooperatives.',
      ],
      indiaGlobalImpact: [
        'Across India, drone-as-a-service models are lowering upfront capital barriers for smallholders, while global robotics teams continue refining detect-and-avoid sensors for shared low-altitude airspace.',
      ],
      conclusion: [
        'Standardized telemetry logging and predictable airspace rules remain the decisive factors in turning autonomous drone pilots into everyday field operations.',
      ],
    },
    sources: [],
  },
  {
    id: 'demo-003',
    slug: 'post-quantum-cryptography-enterprise-apis',
    title:
      'Post-Quantum Cryptography Migration: Practical Readiness for Production APIs',
    subtitle:
      'Inventorying cryptographic dependencies, testing hybrid TLS handshakes, and planning zero-downtime key rotation.',
    excerpt:
      'Demonstration notes on hybrid TLS key exchange, certificate rotation overhead, and inventorying long-lived cryptographic dependencies.',
    category: 'Cybersecurity',
    categorySlug: 'cybersecurity',
    publishedAt: '2026-12-15T11:00:00+05:30',
    displayDate: 'Dec 15, 2026',
    displayTime: '11:00 IST',
    coverImage: '/images/articles/cybersecurity-grid.svg',
    coverAlt:
      'Geometric editorial graphic illustrating layered cryptographic verification rings',
    imageSourceType: 'editorial-illustration',
    featured: false,
    regionFocus: 'Global',
    aiAssisted: true,
    isDemonstration: true,
    sections: {
      introduction: [
        'Note: This is a demonstration dispatch illustrating the Cybersecurity article template.',
        'Transitioning production services to post-quantum cryptography (PQC) is primarily an engineering and asset-inventory challenge rather than a single library upgrade.',
      ],
      backgroundContext: [
        'Public-key algorithms widely used today—such as RSA and elliptic-curve key exchange—are vulnerable in principle to future fault-tolerant quantum computers. Data intercepted today and stored for later decryption ("harvest now, decrypt later") makes early planning relevant for long-lived sensitive records.',
      ],
      technicalExplanation: [
        'Hybrid key exchange pairs a classical algorithm (like X25519) with a lattice-based key encapsulation mechanism (such as ML-KEM) inside TLS 1.3 handshakes. Because post-quantum public keys and ciphertexts are larger than classical equivalents, teams must benchmark handshake packet sizes, MTU fragmentation, and CPU overhead at API gateways.',
        'Equally important is cryptographic agility: abstracting algorithm choices behind configuration and automated certificate management so protocols can be updated without rewriting application code.',
      ],
      whyItMatters: [
        'Organizations that catalog where keys, certificates, and hardcoded ciphers live across microservices, mobile clients, and hardware security modules can schedule migrations before compliance deadlines compress timelines.',
      ],
      conclusion: [
        'Starting with a complete cryptographic bill of materials and testing hybrid TLS in staging environments provides a low-risk path toward quantum-resilient infrastructure.',
      ],
    },
    sources: [],
  },
  {
    id: 'demo-004',
    slug: 'deterministic-builds-modern-engineering-teams',
    title:
      'Deterministic Build Pipelines and Reproducible Tooling in Software Teams',
    subtitle:
      'Reducing CI drift, pinning toolchains, and keeping deployment artifacts auditable across environments.',
    excerpt:
      'Sample engineering brief on reducing CI drift, pinning toolchains, and keeping deployment artifacts auditable across environments.',
    category: 'Software & Development',
    categorySlug: 'software-development',
    publishedAt: '2026-12-12T16:45:00+05:30',
    displayDate: 'Dec 12, 2026',
    displayTime: '16:45 IST',
    coverImage: '/images/articles/software-pipeline.svg',
    coverAlt:
      'Minimalist editorial diagram of deterministic build stages and artifact verification',
    imageSourceType: 'editorial-illustration',
    featured: false,
    regionFocus: 'Global',
    aiAssisted: true,
    isDemonstration: true,
    sections: {
      introduction: [
        'Note: This is a demonstration dispatch for the Software & Development category.',
        'When a build passes on a developer workstation and fails in continuous integration—or produces subtly different binaries across runs—teams lose hours diagnosing environmental drift.',
      ],
      backgroundContext: [
        'Modern web and backend projects pull hundreds of transitive dependencies, native bindings, and compiler toolchains. Unpinned package ranges, ambient environment variables, and non-deterministic timestamps can all alter build outputs.',
      ],
      technicalExplanation: [
        'Deterministic pipelines enforce strict lockfiles, pinned compiler versions, isolated build sandboxes, and content-addressed caching. By stripping non-reproducible metadata (such as build host paths or wall-clock timestamps) from artifacts, identical source commits yield bit-for-bit verifiable outputs.',
      ],
      whyItMatters: [
        'Reproducible builds improve both developer velocity and supply-chain security: engineers can trust remote build caches, and security teams can verify that deployed artifacts match audited source trees.',
      ],
      conclusion: [
        'Investing early in locked toolchains and clean build boundaries pays compounding dividends as codebases and engineering teams grow.',
      ],
    },
    sources: [],
  },
  {
    id: 'demo-005',
    slug: 'multi-region-failover-low-latency-workloads',
    title:
      'Multi-Region Failover Patterns for Low-Latency Edge and Cloud Workloads',
    subtitle:
      'Balancing active-active routing, state replication trade-offs, and automated health verification.',
    excerpt:
      'Demonstration overview of active-active routing, state replication trade-offs, and automated health checks for resilient cloud services.',
    category: 'Cloud & DevOps',
    categorySlug: 'cloud-devops',
    publishedAt: '2026-12-09T10:20:00+05:30',
    displayDate: 'Dec 9, 2026',
    displayTime: '10:20 IST',
    coverImage: '/images/articles/cloud-topology.svg',
    coverAlt:
      'Editorial topology graphic depicting distributed cloud regions and edge routing',
    imageSourceType: 'editorial-illustration',
    featured: false,
    regionFocus: 'Global',
    aiAssisted: true,
    isDemonstration: true,
    sections: {
      introduction: [
        'Note: This is a demonstration dispatch for the Cloud & DevOps category.',
        'High-availability architectures frequently promise seamless multi-region failover, yet poorly tested failover paths can turn a localized outage into a cascading global incident.',
      ],
      development: [
        'Resilient deployments separate stateless edge routing from stateful persistence layers, defining explicit recovery time objectives (RTO) and recovery point objectives (RPO) for each service tier.',
      ],
      technicalExplanation: [
        'Active-active topologies serve traffic from multiple regions simultaneously using DNS or Anycast routing, but require careful conflict resolution or regional data partitioning to avoid cross-region write locks. Active-passive setups simplify data consistency at the cost of verifying that standby capacity is genuinely warm and ready to absorb full traffic.',
        'Automated health checks should validate end-to-end dependency readiness rather than shallow HTTP 200 responses, and failover triggers need hysteresis to prevent oscillation.',
      ],
      whyItMatters: [
        'Clear failover boundaries protect user-facing latency during regional network degradation without introducing unnecessary distributed-consensus complexity into every request.',
      ],
      conclusion: [
        'Regular game-day failover drills—measuring actual traffic shift and database promotion times—remain the most reliable way to validate multi-region designs.',
      ],
    },
    sources: [],
  },
  {
    id: 'demo-006',
    slug: 'reusable-launch-vehicles-small-satellites',
    title:
      'Reusable Launch Systems and Small-Satellite Constellations: Key Milestones',
    subtitle:
      'Examining recovery engineering, rapid cadence, and India’s expanding private space-tech ecosystem.',
    excerpt:
      'Sample briefing covering orbital recovery economics, propulsion telemetry, and India’s expanding private space-tech ecosystem.',
    category: 'Space & Research',
    categorySlug: 'space-research',
    publishedAt: '2026-12-05T08:45:00+05:30',
    displayDate: 'Dec 5, 2026',
    displayTime: '08:45 IST',
    coverImage: '/images/articles/space-orbit.svg',
    coverAlt:
      'Minimalist orbital trajectory diagram with launch vector and satellite nodes',
    imageSourceType: 'editorial-illustration',
    featured: false,
    regionFocus: 'India',
    aiAssisted: true,
    isDemonstration: true,
    sections: {
      introduction: [
        'Note: This is a demonstration dispatch for the Space & Research category.',
        'Lower launch costs and standardized small-satellite buses have shifted orbital missions from rare national milestones to regular commercial and scientific cadences.',
      ],
      backgroundContext: [
        'For decades, expendable launch vehicles dictated conservative payload schedules. Advances in autonomous guidance, reusable booster stages, and additive manufacturing for rocket engines have changed the cost structure of reaching low-Earth orbit.',
      ],
      technicalExplanation: [
        'Reusable stages rely on closed-loop guidance, navigation, and control (GNC) algorithms that adjust thrust vectoring and aerodynamic surfaces in real time during atmospheric re-entry. High-frequency telemetry helps engineers inspect thermal and structural margins between flights.',
      ],
      whyItMatters: [
        'Dedicated small-satellite launches allow Earth-observation, maritime tracking, and communications payloads to reach custom orbital inclinations without waiting for rideshare slots on heavy rockets.',
      ],
      indiaGlobalImpact: [
        'In India, regulatory reforms and collaboration between ISRO and private aerospace startups have accelerated domestic launch vehicle development, propulsion testing, and satellite manufacturing.',
      ],
      conclusion: [
        'As launch cadence matures, attention is increasingly shifting toward orbital debris mitigation, sustainable de-orbiting, and ground-segment automation.',
      ],
    },
    sources: [],
  },
  {
    id: 'demo-007',
    slug: 'compact-multilingual-models-edge-inference',
    title:
      'Compact Multilingual Models for Low-Power Edge Inference Across India',
    subtitle:
      'Quantization, Indic tokenization efficiency, and running domain-specific language models on constrained hardware.',
    excerpt:
      'Demonstration study on quantization, Indic tokenization efficiency, and running domain-specific language models on constrained hardware.',
    category: 'AI & Machine Learning',
    categorySlug: 'ai-machine-learning',
    publishedAt: '2026-12-01T13:10:00+05:30',
    displayDate: 'Dec 1, 2026',
    displayTime: '13:10 IST',
    coverImage: '/images/articles/ai-edge.svg',
    coverAlt:
      'Clean geometric lattice representing quantized neural network layers',
    imageSourceType: 'editorial-illustration',
    featured: false,
    regionFocus: 'India',
    aiAssisted: true,
    isDemonstration: true,
    sections: {
      introduction: [
        'Note: This is a demonstration dispatch exploring compact AI systems.',
        'While frontier cloud models attract headlines, many practical applications—from offline field diagnostics to responsive mobile assistants—require compact models that run reliably on modest hardware.',
      ],
      backgroundContext: [
        'Standard English-centric tokenizers often split Indic scripts into many subword fragments, inflating sequence lengths, memory usage, and inference latency for Hindi, Bengali, Tamil, Marathi, and other regional languages.',
      ],
      technicalExplanation: [
        'Training or adapting tokenizers with balanced multilingual vocabularies reduces token fertility—the average number of tokens per word—directly cutting attention compute and KV-cache memory.',
        'Combined with 4-bit weight quantization and hardware-accelerated runtimes on mobile NPUs or edge GPUs, compact 1B–4B parameter models can deliver usable latency even without continuous cloud connectivity.',
      ],
      whyItMatters: [
        'Efficient edge inference lowers per-query cost, preserves user privacy by keeping data on-device, and extends AI utility to regions with intermittent bandwidth.',
      ],
      indiaGlobalImpact: [
        'For India’s linguistically diverse user base, pairing domain-focused small models with efficient Indic tokenization is one of the highest-leverage engineering paths for accessible software.',
      ],
      conclusion: [
        'Compact models demonstrate that thoughtful data curation and tokenizer design often outperform brute-force parameter scaling for targeted real-world tasks.',
      ],
    },
    sources: [],
  },
];

export const FEATURED_ARTICLE: Article =
  ALL_ARTICLES.find((article) => article.featured) ?? ALL_ARTICLES[0];

export const LATEST_ARTICLES: Article[] = ALL_ARTICLES.filter(
  (article) => article.slug !== FEATURED_ARTICLE.slug
);

export function getArticleUrl(slug: string): string {
  return `/articles/${slug}/`;
}

export function getArticleBySlug(slug: string): Article | undefined {
  return ALL_ARTICLES.find((article) => article.slug === slug);
}

/**
 * Computes estimated reading time from article title, subtitle, and populated sections.
 */
export function calculateReadingTime(article: Article): string {
  const parts: string[] = [article.title];
  if (article.subtitle) {
    parts.push(article.subtitle);
  }
  for (const def of ARTICLE_SECTION_ORDER) {
    const paragraphs = article.sections[def.key];
    if (paragraphs && paragraphs.length > 0) {
      parts.push(...paragraphs);
    }
  }
  const wordCount = parts
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const minutes = Math.max(1, Math.ceil(wordCount / 200));
  return `${minutes} min read`;
}

/**
 * Returns up to `limit` related articles, prioritizing the same category and excluding the current article.
 */
export function getRelatedArticles(
  currentArticle: Article,
  limit = 3
): Article[] {
  const candidates = ALL_ARTICLES.filter(
    (article) => article.slug !== currentArticle.slug
  );
  const sameCategory = candidates.filter(
    (article) => article.categorySlug === currentArticle.categorySlug
  );
  const otherCategories = candidates.filter(
    (article) => article.categorySlug !== currentArticle.categorySlug
  );

  return [...sameCategory, ...otherCategories].slice(0, limit);
}

export function hasArticleCover(article: Article): boolean {
  return /^\/editorial-cover\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\?v=[^#]*)?$/.test(article.coverImage) || Boolean(article.coverImage && article.coverImage !== "none" && article.imageSourceType !== "editorial-illustration" && !article.coverImage.startsWith("/images/articles/"));
}
