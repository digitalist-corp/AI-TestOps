import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { api } from '@/api/client';
import { BriefPreferences, AitBriefPanel } from './AitBriefPanel';

vi.mock('@/api/client', () => ({
  api: { defects: { briefPreferences: vi.fn(), saveBriefPreferences: vi.fn(), brief: vi.fn() } },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('선호와 실행 후 자동 검토를 명시적으로 저장한다', async () => {
  const changed = { preference: '전체', autoReview: true } as const;
  vi.mocked(api.defects.briefPreferences).mockResolvedValue({ preference: '핵심', autoReview: false });
  vi.mocked(api.defects.saveBriefPreferences).mockResolvedValue(changed);
  const updated = vi.fn();
  render(<BriefPreferences projectId="p1" aiEnabled onSaved={updated} />);
  fireEvent.change(await screen.findByLabelText('검토 범위'), { target: { value: '전체' } });
  fireEvent.click(screen.getByLabelText('실행 후 자동 검토'));
  expect(api.defects.saveBriefPreferences).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '설정 저장' }));
  expect(await screen.findByText('저장했어요.')).toBeTruthy();
  expect(api.defects.saveBriefPreferences).toHaveBeenCalledWith('p1', changed);
  expect(updated).toHaveBeenCalledOnce();
});

it('브라우저 AI 표시와 서버 자동 검토가 독립임을 알린다', async () => {
  vi.mocked(api.defects.briefPreferences).mockResolvedValue({ preference: '핵심', autoReview: false });
  render(<BriefPreferences projectId="p1" aiEnabled={false} onSaved={vi.fn()} />);
  expect(await screen.findByText(/브라우저의 AI/)).toBeTruthy();
});

it('반복 실패를 다시 알리지 않은 기록과 근거를 보여 준다', async () => {
  vi.mocked(api.defects.brief).mockResolvedValue({
    requestId: 'r', status: 'SILENT', fresh: true, saved: false, canDecide: true,
    card: { ids: ['EX-2','EX-1'], action: '침묵', tools: ['read_history'] },
  });
  render(<AitBriefPanel projectId="p1" defectKey={{ specPath: 'abc', grep: 'd' }} />);
  expect(await screen.findByText(/다시 알리지/)).toBeTruthy();
  expect(screen.getByText(/이전 기록 조회/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: '승인' })).toBeNull();
});
