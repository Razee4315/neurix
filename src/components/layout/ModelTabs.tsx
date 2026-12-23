import { tokens } from "@/theme/tokens";
import { useNavigate } from "react-router-dom";
import styled from "styled-components";

const Bar = styled.div`
  display: inline-flex;
  gap: 1.5rem;
  margin-bottom: 1.5rem;
`;

const Tab = styled.button<{ $active: boolean }>`
  position: relative;
  min-height: 44px;
  padding: 0;
  border: none;
  background: transparent;
  color: ${({ $active }) => ($active ? tokens.colors.onSurface : tokens.colors.onSurfaceVariant)};
  font-family: ${tokens.typography.fontFamily.headline};
  font-size: ${tokens.typography.fontSize.xl};
  font-weight: ${tokens.typography.fontWeight.semibold};
  letter-spacing: -0.015em;
  cursor: pointer;
  transition: color ${tokens.transitions.fast};

  &:hover { color: ${tokens.colors.onSurface}; }
  &::after {
    content: "";
    position: absolute;
    inset: auto 0 2px;
    height: 2px;
    border-radius: 1px;
    background: ${({ $active }) => ($active ? tokens.colors.primary : "transparent")};
  }
`;

/** Models are one place with two sides: what is here, and what can be had. */
export function ModelTabs({ current }: { current: "installed" | "store" }) {
	const navigate = useNavigate();
	return (
		<Bar role="tablist" aria-label="Models">
			<Tab
				type="button"
				role="tab"
				aria-selected={current === "installed"}
				$active={current === "installed"}
				onClick={() => navigate("/models")}
			>
				Installed
			</Tab>
			<Tab
				type="button"
				role="tab"
				aria-selected={current === "store"}
				$active={current === "store"}
				onClick={() => navigate("/store")}
			>
				Store
			</Tab>
		</Bar>
	);
}
