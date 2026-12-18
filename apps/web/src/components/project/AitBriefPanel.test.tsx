import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { api, type AitBriefView } from '@/api/client';
import { AitBriefPanel } from './AitBriefPanel';

vi.mock('@/api/client', () => ({
  api: { defects: { brief: vi.fn(), analyzeBrief: vi.fn(), decideBrief: vi.fn() } },
}));

const key = { specPath: 'tests/demo.spec.ts', grep: '문의하기' };

const card = {
  ids: ['EX-12'],
  action: '즉시',
  reason: '계획과 검사 목적이 다름',
  uncertainty: '제품 결함 여부 미확인',
  question: '계획과 검사 대상이 맞나요?',
  conflict: true,
  model: '모의',
  tools: ['read_case_evidence', 'read_history'],
  retest: '동일 역할·환경·버전에서 재실행',
  observation: {
    id: 'EX-12',
    expected: '계획 표 첫 행이 보인다',
    check: '시연 확인 > 문의하기 링크가 보인다',
    assertion: null,
    step: 'Timeout: 5000ms',
    result: '실패',
  },
};

const view = (over: Partial<AitBriefView>): AitBriefView => ({
  requestId: 'ait-abc-123',
  status: 'PENDING',
  fresh: true,
  canDecide: true,
  saved: false,
  card,
  ...over,
});

const renderPanel = (blocked: string | null = null) =>
  render(<AitBriefPanel projectId="p1" defectKey={key} requestBlockedReason={blocked} />);

beforeEach(() => {
  vi.mocked(api.defects.brief).mockResolvedValue(view({}));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AIT Brief 근거 검토 패널', () => {
  it('근거 · 불확실성 · 질문과 모의 판단 표시를 보여 준다', async () => {
    renderPanel();

    expect(await screen.findByText('계획과 검사 대상이 맞나요?')).toBeTruthy();
    expect(screen.getByText('계획 표 첫 행이 보인다')).toBeTruthy();
    expect(screen.getByText('제품 결함 여부 미확인')).toBeTruthy();
    expect(screen.getByText('EX-12', { selector: 'code' })).toBeTruthy();
    expect(screen.getByText('모의 판단')).toBeTruthy();
    expect(screen.getByText(/검사 원문 없음/)).toBeTruthy();
    expect(api.defects.brief).toHaveBeenCalledWith('p1', key);
  });

  it('PM 이 승인을 누르면 요청 ID 로 결정하고 저장 결과를 보여 준다', async () => {
    vi.mocked(api.defects.decideBrief).mockResolvedValueOnce(view({ status: 'APPROVED', saved: true }));
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: '승인' }));

    expect(await screen.findByText(/승인됨/)).toBeTruthy();
    expect(api.defects.decideBrief).toHaveBeenCalledWith('p1', key, 'ait-abc-123', 'approve');
    expect(screen.queryByRole('button', { name: '승인' })).toBeNull();
  });

  it('거절하면 같은 근거로 다시 묻지 않는다고 알린다', async () => {
    vi.mocked(api.defects.decideBrief).mockResolvedValueOnce(view({ status: 'REJECTED' }));
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: '거절' }));

    expect(await screen.findByText(/거절됨/)).toBeTruthy();
    expect(api.defects.decideBrief).toHaveBeenCalledWith('p1', key, 'ait-abc-123', 'reject');
  });

  it('새로고침 뒤에도 서버가 돌려준 결정을 그대로 보여 준다', async () => {
    vi.mocked(api.defects.brief).mockResolvedValueOnce(view({ status: 'APPROVED', saved: true }));
    renderPanel();

    expect(await screen.findByText(/승인됨/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '승인' })).toBeNull();
  });

  it('팀원에게는 결정 버튼이 없다', async () => {
    vi.mocked(api.defects.brief).mockResolvedValueOnce(view({ canDecide: false }));
    renderPanel();

    expect(await screen.findByText(/PM 또는 관리자만 결정/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '승인' })).toBeNull();
  });

  it('후속 성공 · 근거 변경이면 승인해도 저장하지 않는다고 미리 알린다', async () => {
    vi.mocked(api.defects.brief).mockResolvedValueOnce(view({ fresh: false }));
    renderPanel();

    expect(await screen.findByText(/승인해도 저장하지 않아요/)).toBeTruthy();
  });

  it('아직 분석 전이면 PM 이 요청하고, AI 를 끈 사용자는 요청하지 않는다', async () => {
    vi.mocked(api.defects.brief).mockResolvedValue(view({ status: 'NOT_ANALYZED', card: null }));
    vi.mocked(api.defects.analyzeBrief).mockResolvedValueOnce(view({}));
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: '근거 검토 요청' }));
    expect(await screen.findByText('계획과 검사 대상이 맞나요?')).toBeTruthy();
    expect(api.defects.analyzeBrief).toHaveBeenCalledWith('p1', key);

    cleanup();
    renderPanel('AI를 꺼 두어 새 분석은 요청하지 않아요.');
    expect(await screen.findByText('AI를 꺼 두어 새 분석은 요청하지 않아요.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '근거 검토 요청' })).toBeNull();
  });

  it('근거 부족 보류와 분석기 꺼짐을 구분해 보여 준다', async () => {
    vi.mocked(api.defects.brief).mockResolvedValueOnce(
      view({ status: 'DEFERRED', card: { ...card, action: '보류', reason: '원문 부족', observation: { ...card.observation, expected: null } } }),
    );
    renderPanel();
    expect(await screen.findByText(/근거 부족으로 보류/)).toBeTruthy();

    cleanup();
    vi.mocked(api.defects.brief).mockResolvedValueOnce(view({ status: 'DISABLED', card: null }));
    renderPanel();
    expect(await screen.findByText(/분석기가 꺼져 있어요/)).toBeTruthy();
  });

  it('불러오기 실패는 알림으로 보여 주고 다시 시도할 수 있다', async () => {
    vi.mocked(api.defects.brief).mockRejectedValueOnce(new Error('AIT Brief 분석기에 연결하지 못했어요.'));
    renderPanel();

    expect((await screen.findByRole('alert')).textContent).toContain('연결하지 못했어요');
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('계획과 검사 대상이 맞나요?')).toBeTruthy();
  });
});
