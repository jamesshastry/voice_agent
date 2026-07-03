import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';

export const voiceAgentTheme = defineTheme({
  name: 'voice-agent',
  extends: neutralTheme,
  tokens: {
    '--color-accent': ['#0064E0', '#7fbcff'],
    '--color-text-accent': ['#0064E0', '#7fbcff'],
    '--color-background-body': ['#F1F4F7', '#0f1115'],
    '--color-background-surface': ['#FFFFFF', '#181c24'],
    '--color-background-card': ['#FFFFFF', '#181c24'],
    '--color-background-muted': ['#0536590C', '#1111127F'],
    '--color-border': ['#05365919', '#2a3140'],
    '--color-border-emphasized': ['#CCD3DB', '#2a3140'],
    '--color-text-primary': ['#0A1317', '#e6e9ef'],
    '--color-text-secondary': ['#4E606F', '#8a93a6'],
    '--color-success': ['#0D8626', '#95e3a8'],
    '--color-warning': ['#E9AF08', '#ffd07f'],
    '--color-error': ['#E3193B', '#ff8888'],
  },
  radius: { base: 4, multiplier: 1 },
});
