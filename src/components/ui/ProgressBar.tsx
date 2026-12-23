import { tokens } from "@/theme/tokens";
import styled from "styled-components";

const Track = styled.div`
  height: 6px;
  border-radius: 3px;
  overflow: hidden;
  background: ${tokens.colors.surfaceContainerHighest};
`;

const Fill = styled.div<{ $failed: boolean }>`
  height: 100%;
  border-radius: 3px;
  /* A failed download is not progress: the bar goes to the error tone. */
  background: ${({ $failed }) => ($failed ? tokens.colors.error : tokens.colors.primary)};
  transition: width ${tokens.transitions.gauge};
`;

/** `value` runs from 0 to 100. */
export function ProgressBar({ value, label, failed = false }: { value: number; label: string; failed?: boolean }) {
	const at = Math.max(0, Math.min(100, value));
	return (
		<Track role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at)}>
			<Fill $failed={failed} style={{ width: `${at}%` }} />
		</Track>
	);
}
