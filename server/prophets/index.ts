import type { StoredPost } from '../app.ts';
import { PROPHET_GROUP_1 } from './group1.ts';
import { PROPHET_GROUP_2 } from './group2.ts';
import { PROPHET_GROUP_3 } from './group3.ts';
import { PROPHET_GROUP_4 } from './group4.ts';
import { PROPHET_GROUP_5 } from './group5.ts';

export const PROPHET_STORIES: StoredPost[] = [
  ...PROPHET_GROUP_1,
  ...PROPHET_GROUP_2,
  ...PROPHET_GROUP_3,
  ...PROPHET_GROUP_4,
  ...PROPHET_GROUP_5,
];
