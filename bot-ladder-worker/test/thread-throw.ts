/** A thread entry for the runner's tests (R3b.2-3 (3)): it throws before it answers, so the thread emits 'error'. */
throw new Error('the thread threw before it answered');
