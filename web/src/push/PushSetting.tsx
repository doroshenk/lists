import type { PushStatus } from './push';
import { usePushSwitch } from './use-push-switch';

const WHY_NOT: Partial<Record<PushStatus, string>> = {
  blocked: 'Notifications from Lists are blocked. You can allow them in your phone’s settings.',
  unavailable: 'This browser does not support them.',
  'not-installed': 'Add Lists to your Home Screen to get them.',
};

/** Whether this phone gets push notifications, as a row of the settings screen. */
export function PushSetting() {
  const { status, busy, problem, turnOn, turnOff } = usePushSwitch();
  const why = status && WHY_NOT[status];

  return (
    <div>
      <dt>Push notifications</dt>
      <dd>
        {status && (status === 'on' ? 'On' : 'Off')}
        {status === 'on' && (
          <button type="button" disabled={busy} onClick={turnOff}>
            Turn off
          </button>
        )}
        {status === 'off' && (
          <button type="button" disabled={busy} onClick={turnOn}>
            Turn on
          </button>
        )}
      </dd>
      {why && <dd className="why">{why}</dd>}
      {problem && (
        <dd role="alert" className="why problem">
          {problem}
        </dd>
      )}
    </div>
  );
}
