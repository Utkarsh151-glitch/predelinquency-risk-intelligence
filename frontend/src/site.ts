export const SITE_NAME = "Pre-delinquency risk";
export const AUTHOR = "Utkarsh Vaibhav";

const REPOSITORY = "https://github.com/Utkarsh151-glitch/predelinquency-risk-intelligence";
export const repositoryCommit = (hash: string) => `${REPOSITORY}/commit/${hash}`;
export const repositoryFile = (path: string) => `${REPOSITORY}/blob/main/${path}`;

export const FOOTER_LINKS = [
  { label: "GitHub", href: "https://github.com/Utkarsh151-glitch" },
  { label: "LinkedIn", href: "https://www.linkedin.com/in/utkarsh-vaibhav-76aa99300/" },
  { label: "Repository", href: REPOSITORY },
  { label: "Model card", href: repositoryFile("docs/MODEL_CARD.md") },
  { label: "Data rules", href: repositoryFile("docs/DATA.md") },
];
