import { useCallback, useEffect, useId, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { api, type AitBriefCard, type AitBriefPreferences, type AitBriefStatus, type AitBriefView } from '@/api/client';
import type { PlanItemKey } from '@/types';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeProps } from '@/components/ui/Badge';

/** 상태별 한 줄 안내. PENDING 은 버튼 · 안내를 따로 그린다 */
const STATUS: Partial<Record<AitBriefStatus, { label: string; variant: BadgeProps['variant'] }>> = {
  PENDING: { label: 'PM 확인 대기', variant: 'warning' },
  APPROVED: { label: '승인됨 · 로컬 발신함에 1건 저장했어요', variant: 'success' },
  REJECTED: { label: '거절됨 · 같은 근거로는 다시 묻지 않아요', variant: 'neutral' },
  CANCELLED: { label: '취소됨 · 저장하지 않았어요', variant: 'neutral' },
  EXPIRED: { label: '만료됨 · 저장하지 않았어요', variant: 'neutral' },
  STALE: { label: '최신 결과가 바뀌어 저장하지 않았어요', variant: 'neutral' },
  BUNDLED: { label: '묶음 보관 · 지금 확인할 필요는 없어요', variant: 'info' },
  SILENT: { label: '변경된 근거가 없어 다시 알리지 않았어요', variant: 'neutral' },
  DEFERRED: { label: '근거 부족으로 보류했어요', variant: 'warning' },
  CORRECTED: { label: '근거가 바뀌어 정정했어요 · 저장하지 않아요', variant: 'success' },
};

const FACTS: { key: keyof NonNullable<AitBriefCard['observation']>; label: string; empty: string }[] = [
  { key: 'expected', label: '계획 기대값', empty: '계획에 기대값이 없어요' },
  { key: 'check', label: '검사 설명', empty: '없음' },
  { key: 'assertion', label: '검사 원문', empty: '검사 원문 없음 · 설명 불일치까지만 판단해요' },
  { key: 'step', label: '실패 단계', empty: '없음' },
  { key: 'result', label: '실행 결과', empty: '없음' },
];

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/**
 * 결함 펼침의 AIT Brief 근거 검토. 펼치면 카드 · 결정 상태를 읽고, PM · 관리자만 검토 요청 · 승인 · 거절한다.
 * 승인은 로컬 발신함 저장뿐이고 자동 수정 · 발송은 없다. requestBlockedReason 이 있으면(AI 를 끔) 새 분석만 막는다.
 */
export function AitBriefPanel({
  projectId,
  defectKey,
  requestBlockedReason = null,
}: {
  projectId: string;
  defectKey: PlanItemKey;
  requestBlockedReason?: string | null;
}) {
  const [view, setView] = useState<AitBriefView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'load' | 'analyze' | 'approve' | 'reject' | null>('load');
  const titleId = useId();
  const { specPath, grep } = defectKey;

  const load = useCallback(() => {
    let alive = true;
    setBusy('load');
    setError('');
    // 비동기 안에서 부른다: api 가 없거나 던져도 화면이 아니라 오류 문구로 끝난다
    Promise.resolve()
      .then(() => api.defects.brief(projectId, { specPath, grep }))
      .then((v) => alive && setView(v))
      .catch((err) => alive && setError(errorText(err, 'AIT Brief 를 불러오지 못했어요.')))
      .finally(() => alive && setBusy(null));
    return () => {
      alive = false;
    };
  }, [projectId, specPath, grep]);

  useEffect(load, [load]);

  const run = async (kind: 'analyze' | 'approve' | 'reject') => {
    if (!view) return;
    setBusy(kind);
    setError('');
    try {
      setView(
        kind === 'analyze'
          ? await api.defects.analyzeBrief(projectId, { specPath, grep })
          : await api.defects.decideBrief(projectId, { specPath, grep }, view.requestId, kind),
      );
    } catch (err) {
      setError(errorText(err, kind === 'analyze' ? '근거 검토를 요청하지 못했어요.' : '결정을 저장하지 못했어요.'));
    } finally {
      setBusy(null);
    }
  };

  const card = view?.card ?? null;
  const status = view ? STATUS[view.status] : undefined;
  const live = card?.model && card.model !== '모의' ? card.model : null;

  return (
    <section aria-labelledby={titleId} aria-busy={busy !== null} className="space-y-3 rounded-md border border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 id={titleId} className="text-sm font-medium text-foreground">
          AIT Brief 근거 검토
        </h4>
        {card?.model && <Badge variant={live ? 'ai' : 'neutral'}>{live ? `실모델 · ${live}` : '모의 판단'}</Badge>}
        {status && (
          <Badge variant={status.variant} aria-live="polite">
            {status.label}
          </Badge>
        )}
      </div>

      {busy === 'load' && !view && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          근거를 불러오는 중이에요
        </p>
      )}

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>{error}</span>
          {!view && (
            <Button size="xs" variant="outline" onClick={load}>
              다시 시도
            </Button>
          )}
        </div>
      )}

      {view?.status === 'DISABLED' && (
        <p className="text-xs text-muted-foreground">
          AIT Brief 분석기가 꺼져 있어요. 관리자가 어댑터를 연결하면 쓸 수 있어요.
        </p>
      )}

      {view?.status === 'NOT_ANALYZED' &&
        (requestBlockedReason ? (
          <p className="text-xs text-muted-foreground">{requestBlockedReason}</p>
        ) : view.canDecide ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="xs" variant="secondary" disabled={busy !== null} onClick={() => run('analyze')}>
              {busy === 'analyze' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              근거 검토 요청
            </Button>
            <span className="text-xs text-muted-foreground">
              {busy === 'analyze' ? '실행 · 계획 근거를 조회해 판단하는 중이에요' : '실행 · 계획 근거를 읽고 확인할 질문을 만들어요.'}
            </span>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">아직 검토 전이에요. 검토 요청은 PM 또는 관리자만 할 수 있어요.</p>
        ))}

      {card && <BriefCard card={card} />}
      {view && view.status !== 'DISABLED' && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Button size="xs" variant="outline" disabled={busy !== null} onClick={() => load()}>검토 상태 새로고침</Button>
          {card && (
            <details>
              <summary className="cursor-pointer text-primary">판단 이력과 근거</summary>
              <ol className="mt-2 space-y-1">
                <li>실행 근거 {card.ids?.join(' · ') || '미확인'}</li>
                {card.tools?.includes('read_case_evidence') && <li>계획과 검사 내용 조회</li>}
                {card.tools?.includes('read_history') && <li>이전 기록 조회</li>}
                {!!card.changes?.length && <li>바뀐 항목 {card.changes.map((key) => FACTS.find((f) => f.key === key)?.label ?? key).join(' · ')}</li>}
                <li>검토 결과 {card.action ?? '미확인'} · {view.saved ? '발신함 저장 완료' : '발신함에 저장되지 않음'}</li>
              </ol>
            </details>
          )}
        </div>
      )}

      {view?.status === 'PENDING' &&
        (view.canDecide ? (
          <div className="space-y-2">
            {!view.fresh && (
              <p className="text-xs text-warning">후속 실행에서 성공했거나 근거가 바뀌었어요. 승인해도 저장하지 않아요.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="xs" disabled={busy !== null} onClick={() => run('approve')}>
                {busy === 'approve' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                승인
              </Button>
              <Button size="xs" variant="outline" disabled={busy !== null} onClick={() => run('reject')}>
                {busy === 'reject' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
                거절
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">PM 또는 관리자만 결정할 수 있어요.</p>
        ))}

      {view && view.status !== 'DISABLED' && (
        <p className="text-xs text-muted-foreground">
          자동 수정 · 발송은 하지 않아요. 승인하면 로컬 발신함에만 저장해요. 정리한 근거만 보내고 원문 로그는 보내지 않아요.
        </p>
      )}
    </section>
  );
}

function BriefCard({ card }: { card: AitBriefCard }) {
  const obs = card.observation ?? {};
  return (
    <div className="space-y-2 text-sm">
      <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[7rem_1fr]">
        {FACTS.map(({ key, label, empty }) => (
          <div key={key} className="contents">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={obs[key] ? 'break-all text-foreground' : 'text-xs text-muted-foreground'}>{obs[key] || empty}</dd>
          </div>
        ))}
      </dl>
      {(card.ids?.length ?? 0) > 0 && (
        <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          근거 ID
          {card.ids!.map((id) => (
            <code key={id} className="rounded bg-muted px-1.5 py-0.5 text-foreground">
              {id}
            </code>
          ))}
        </p>
      )}
      <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[7rem_1fr]">
        {card.question && (
          <div className="contents">
            <dt className="text-xs text-muted-foreground">확인 질문</dt>
            <dd className="font-medium text-foreground">{card.question}</dd>
          </div>
        )}
        {card.reason && (
          <div className="contents">
            <dt className="text-xs text-muted-foreground">판단 이유</dt>
            <dd className="text-foreground">{card.reason}</dd>
          </div>
        )}
        {card.uncertainty && (
          <div className="contents">
            <dt className="text-xs text-muted-foreground">불확실성</dt>
            <dd className="text-foreground">{card.uncertainty}</dd>
          </div>
        )}
        {card.retest && (
          <div className="contents">
            <dt className="text-xs text-muted-foreground">재검증 조건</dt>
            <dd className="text-foreground">{card.retest}</dd>
          </div>
        )}
        {card.error && (
          <div className="contents">
            <dt className="text-xs text-muted-foreground">보류 사유</dt>
            <dd className="text-foreground">{card.error}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/** 상위에서 프로젝트와 사용자별로 분리하고 PM·관리자에게만 표시한다. */
export function BriefPreferences({ projectId, aiEnabled, onSaved }: {
  projectId: string;
  aiEnabled: boolean;
  onSaved: () => void;
}) {
  const [saved, setSaved] = useState<AitBriefPreferences | null>(null);
  const [draft, setDraft] = useState<AitBriefPreferences | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setMessage('');
    api.defects.briefPreferences(projectId).then((value) => {
      if (active) setSaved(value);
    }).catch((err) => {
      if (active && err?.status !== 403) setMessage('내 검토 설정을 불러오지 못했어요.');
    });
    return () => { active = false; };
  }, [projectId, retry]);

  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    setMessage('');
    try {
      setSaved(await api.defects.saveBriefPreferences(projectId, draft));
      setDraft(null);
      setMessage('저장했어요.');
      onSaved();
    } catch (err) {
      if ((err as { status?: number })?.status === 403) setSaved(null);
      else setMessage('설정을 저장하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  if (!saved) return message ? (
    <p className="text-sm text-muted-foreground">{message} <Button size="xs" variant="outline" onClick={() => setRetry(retry + 1)}>다시 시도</Button></p>
  ) : null;
  const value = draft ?? saved;
  const dirty = saved.autoReview !== value.autoReview || saved.preference !== value.preference;
  return (
    <section aria-label="내 AIT Brief 설정" className="space-y-2 rounded-md border border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <h4 className="font-medium">AIT Brief · 내 검토 설정</h4>
        <select aria-label="검토 범위" disabled={saving} className="h-8 rounded-sm border border-border bg-card px-2"
          value={value.preference} onChange={(e) => {
            setMessage('');
            setDraft({ ...value, preference: e.target.value === '전체' ? '전체' : '핵심' });
          }}>
          <option value="핵심">핵심만 확인</option>
          <option value="전체">전체 확인</option>
        </select>
        <label className="flex items-center gap-2">
          <input type="checkbox" disabled={saving} checked={value.autoReview}
            onChange={(e) => { setMessage(''); setDraft({ ...value, autoReview: e.target.checked }); }} />
          실행 후 자동 검토
        </label>
        <Button size="xs" disabled={!dirty || saving} onClick={save}>{saving ? '저장 중' : '설정 저장'}</Button>
        <span role="status" className="text-xs text-muted-foreground">{message}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        {value.preference === '핵심' ? '일반 실패는 묶고 확인할 쟁점만 바로 보여 줘요.' : '일반 실패도 바로 검토해요.'}
        {' '}자동 검토는 이 프로젝트에서 내 계정에만 적용되며 승인이나 발송은 하지 않아요.
      </p>
      {(!aiEnabled || value.autoReview || saved.autoReview) && (
        <p className="text-xs text-muted-foreground">
          브라우저의 AI 스위치를 꺼도 서버의 자동 검토 설정은 유지돼요. 자동 검토를 끄려면 체크를 해제하고 저장하세요.
        </p>
      )}
    </section>
  );
}
