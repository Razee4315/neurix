import { Icon } from "@/components/ui/Icon";
import { tokens } from "@/theme/tokens";
import type { ReactNode } from "react";
import styled, { keyframes } from "styled-components";

const fadeIn = keyframes`
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
`;

const Container = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 2.5rem 1.5rem;
  text-align: center;
  animation: ${fadeIn} 0.3s ease-out both;
`;

const Message = styled.p`
  font-family: ${tokens.typography.fontFamily.headline};
  font-size: ${tokens.typography.fontSize.lg};
  font-weight: ${tokens.typography.fontWeight.semibold};
  color: ${tokens.colors.onSurface};
  max-width: 260px;
  margin-top: 0.875rem;
`;

const Subtitle = styled.p`
  font-size: ${tokens.typography.fontSize.base};
  color: ${tokens.colors.onSurfaceVariant};
  max-width: 280px;
  margin-top: 0.375rem;
  line-height: ${tokens.typography.lineHeight.relaxed};
`;

const Actions = styled.div`
  margin-top: 1rem;
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  justify-content: center;
`;

interface EmptyStateProps {
	icon?: string;
	message?: string;
	subtitle?: string;
	/** Call-to-action buttons. */
	children?: ReactNode;
}

export function EmptyState({
	icon = "search",
	message = "No results found",
	subtitle,
	children,
}: EmptyStateProps) {
	return (
		<Container>
			<Icon name={icon} size={28} color={tokens.colors.outline} />
			<Message>{message}</Message>
			{subtitle && <Subtitle>{subtitle}</Subtitle>}
			{children && <Actions>{children}</Actions>}
		</Container>
	);
}
