import type { Message } from './conversation';

export const teachingExample: readonly Message[] = [
  { id: '1', speaker: 'user', content: 'Correlation means two variables are related, while causation means that one variable causes a change in another.' },
  { id: '2', speaker: 'alu', content: 'Thank you! I found an interesting study on Earth.\n\n'
    + 'In a survey, students who listened to music while studying tended to get higher exam scores. The researchers suggested studying with music to improve exam results.\n\n'
    + 'Does their evidence support that advice? Why or why not?' },
];

export const reflectionExample: readonly Message[] = [
  { id: '1', speaker: 'user', content: 'Maybe music helps students concentrate.' },
  { id: '2', speaker: 'alu', content: 'But could something else explain their higher scores?' },
  { id: '3', speaker: 'user', content: "I hadn't considered that. Maybe they spend more time studying. The survey doesn't prove causation." },
  { id: '4', speaker: 'alu', content: "Aha! Now that we've discussed these ideas, could you summarise what correlation and causation mean and how they differ?" },
  { id: '5', speaker: 'user', content: 'Correlation means variables are associated. Causation means one affects another. Association alone cannot establish causation.' },
  { id: '6', speaker: 'alu', content: 'I found another survey. Employees who used computers more at work were more likely to wear corrective lenses. Researchers suggested reducing computer use to protect eyesight. Does their evidence support that advice? Why or why not?' },
  { id: '7', speaker: 'user', content: 'Not necessarily. Age might influence both. The survey alone cannot establish causation.' },
];
