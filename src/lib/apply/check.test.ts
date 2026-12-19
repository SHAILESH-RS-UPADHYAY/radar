import { expect, it } from 'vitest';
import { checkAnswer } from './check';

it('solves the small questions a form checks you with', () => {
  for (const [label, want] of [
    ["How many E's are in 17?", '4'],
    ['How many E’s are in 17? *', '4'],
    ['How many times does the letter "r" appear in the word "strawberry"?', '3'],
    ['How many s in Mississippi?', '4'],
    ["How many letters are in the word 'python'?", '6'],
    ['What is 7 + 5?', '12'],
    ['What is seven plus twenty-one?', '28'],
    ['3 + 4 x 2 =', '11'],
    ['Solve: 12 / 4', '3'],
    ["Please type the word 'blue' backwards", 'eulb'],
  ])
    expect(checkAnswer(label), label).toBe(want);
});

it('leaves what it is not sure of to you, and every CAPTCHA', () => {
  for (const label of [
    'How many e are in your full name?',
    "How many N's are in 101?",
    'What is 7 / 2?',
    'What comes next: 2, 4, 8?',
    'CAPTCHA: what is 2 + 2?',
  ])
    expect(checkAnswer(label), label).toBe('');
});

it('is not fooled by ordinary questions', () => {
  for (const label of [
    'How many years of experience do you have in Python?',
    'What is your notice period?',
    'How many people are in your team?',
    'What is 24/7 support to you?',
    'What is your expected salary?',
    'Write a short note about yourself',
  ])
    expect(checkAnswer(label), label).toBeNull();
});
