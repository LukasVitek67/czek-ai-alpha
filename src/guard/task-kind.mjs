// OpenCode uses ESM. Both this plugin and the desktop router must resolve the same task.
import classifier from './task-kind.cjs';
export const { plain, taskKind, isInternalPrompt, isQuestion } = classifier;
