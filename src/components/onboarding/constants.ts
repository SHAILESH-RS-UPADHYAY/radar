// Static option lists for the onboarding wizard. Preferences offers the same cities.
import { countryFrom } from '@/lib/geo/city-companies';

export const TOP_CITIES: Record<string, string[]> = {
  India: [
    'Bangalore',
    'Mumbai',
    'Delhi',
    'Hyderabad',
    'Chennai',
    'Pune',
    'Kolkata',
    'Ahmedabad',
    'Gurugram',
    'Noida',
    'Chandigarh',
    'Jaipur',
    'Lucknow',
    'Indore',
    'Kochi',
    'Thiruvananthapuram',
    'Coimbatore',
    'Mysore',
    'Bhubaneswar',
    'Guwahati',
    'Nagpur',
    'Patna',
    'Bhopal',
    'Surat',
    'Visakhapatnam',
  ],
  USA: ['San Francisco', 'New York', 'Austin', 'Seattle', 'Chicago', 'Boston', 'Los Angeles'],
  UK: ['London', 'Manchester', 'Edinburgh', 'Cambridge', 'Bristol'],
  Canada: ['Toronto', 'Vancouver', 'Montreal', 'Waterloo', 'Calgary'],
  Australia: ['Sydney', 'Melbourne', 'Brisbane', 'Perth'],
  'New Zealand': ['Auckland', 'Wellington', 'Christchurch'],
  Germany: ['Berlin', 'Munich', 'Hamburg', 'Frankfurt', 'Cologne'],
  Singapore: ['Singapore'],
  UAE: ['Dubai', 'Abu Dhabi'],
};

/** The list above that belongs to a country ("US" is "USA"); undefined for a country without one. */
export const cityList = (code: string) => Object.keys(TOP_CITIES).find((c) => countryFrom(c)?.code === code);

export const REMOTE_REGIONS = [
  'Worldwide',
  'India',
  'USA',
  'UK',
  'Canada',
  'Australia',
  'New Zealand',
  'Germany',
  'Singapore',
  'UAE',
  'Europe',
  'Asia & Pacific',
  'Latin America',
];

export const FIELDS_OF_STUDY = [
  'Computer Science & IT',
  'Electrical & Electronics',
  'Mechanical & Civil',
  'Business & Management (BBA/MBA)',
  'Arts & Humanities',
  'Natural Sciences',
  'Other',
];

export const ROLES = [
  'Software Engineer',
  'Frontend Engineer',
  'Backend Engineer',
  'Fullstack Engineer',
  'AI / ML Engineer',
  'Data Scientist',
  'Product Manager',
  'UI / UX Designer',
  'DevOps / SRE',
  'QA / Test Engineer',
  'Security Engineer',
  'Data Analyst',
  'Business Analyst',
  'Product Designer',
  'Graphic Designer',
  'Marketing',
  'Content Writer',
  'Sales',
  'Customer Success',
  'Finance & Accounts',
  'HR & Recruiting',
  'Operations',
  'Other',
];

/** Starter skills offered when someone onboards without a resume; they can remove or add any. */
export const ROLE_SKILLS: Record<string, string[]> = {
  'Software Engineer': ['python', 'java', 'data structures', 'algorithms', 'sql', 'git'],
  'Frontend Engineer': ['javascript', 'typescript', 'react', 'html', 'css', 'tailwind'],
  'Backend Engineer': ['python', 'node.js', 'sql', 'postgresql', 'rest api', 'docker'],
  'Fullstack Engineer': ['javascript', 'typescript', 'react', 'node.js', 'sql', 'git'],
  'AI / ML Engineer': ['python', 'machine learning', 'pytorch', 'llm', 'rag', 'sql'],
  'Data Scientist': ['python', 'sql', 'machine learning', 'pandas', 'statistics', 'tableau'],
  'Product Manager': ['product roadmap', 'agile', 'jira', 'a/b testing', 'sql', 'figma'],
  'UI / UX Designer': ['figma', 'wireframing', 'prototyping', 'ux research', 'photoshop'],
  'DevOps / SRE': ['docker', 'kubernetes', 'aws', 'linux', 'ci/cd', 'terraform'],
  'QA / Test Engineer': ['selenium', 'python', 'java', 'jira', 'sql', 'agile'],
  'Security Engineer': ['linux', 'python', 'aws', 'networking', 'docker'],
  'Data Analyst': ['sql', 'excel', 'power bi', 'tableau', 'python', 'google sheets'],
  'Business Analyst': ['excel', 'sql', 'power bi', 'jira', 'agile', 'powerpoint'],
  'Product Designer': ['figma', 'prototyping', 'wireframing', 'ux research', 'illustrator'],
  'Graphic Designer': ['photoshop', 'illustrator', 'canva', 'figma', 'after effects'],
  Marketing: ['seo', 'sem', 'google analytics', 'social media', 'email marketing', 'canva'],
  'Content Writer': ['content writing', 'seo', 'social media', 'canva', 'google analytics'],
  Sales: ['lead generation', 'crm', 'salesforce', 'hubspot', 'excel', 'powerpoint'],
  'Customer Success': ['crm', 'zendesk', 'excel', 'salesforce', 'hubspot'],
  'Finance & Accounts': ['excel', 'accounting', 'tally', 'gst', 'financial modelling', 'sap'],
  'HR & Recruiting': ['recruitment', 'payroll', 'excel', 'google sheets', 'powerpoint'],
  Operations: ['excel', 'supply chain', 'sql', 'google sheets', 'sap', 'powerpoint'],
};

export const ORG_CULTURES = [
  { id: 'Garage', icon: '🚀', title: 'The Garage', desc: 'Early-Stage Startups' },
  { id: 'Rocketship', icon: '☄️', title: 'The Rocketship', desc: 'Hyper-Growth (Series B/C)' },
  { id: 'Establishment', icon: '🏢', title: 'The Establishment', desc: 'Mid-Size & Scale-ups' },
  { id: 'Titans', icon: '🏛️', title: 'The Titans', desc: 'MNCs & Fortune 500' },
  { id: 'DeepEnd', icon: '🔬', title: 'The Deep End', desc: 'Research & Deep Tech' },
];
