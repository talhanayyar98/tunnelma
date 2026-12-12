import { describe, expect, it } from 'vitest';

import { ApiRequestError, problemText } from './api';

describe('problemText', () => {
  it('lists what is wrong in each field of a rejected request', () => {
    const error = new ApiRequestError(400, 'invalid_request', 'The request is not valid.', {
      issues: [
        { path: 'title', message: 'Too short' },
        { path: '', message: 'Unknown key' },
      ],
      summary: '…',
    });
    expect(problemText(error)).toBe('The request is not valid. title: Too short; Unknown key');
  });

  it('gives the message of any other error', () => {
    expect(problemText(new ApiRequestError(409, 'task_exists', 'Taken.'))).toBe('Taken.');
    expect(problemText(new Error('Oops'))).toBe('Oops');
    expect(problemText('?')).toBe('Something went wrong.');
  });
});
