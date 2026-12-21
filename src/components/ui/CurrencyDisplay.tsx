import { FinancialFigure } from './FinancialFigure.tsx';

interface CurrencyDisplayProps {
  cents: number;
  showPlus?: boolean;
  parensForNegative?: boolean;
  semantic?: boolean;
  className?: string;
}

export function CurrencyDisplay({
  cents,
  showPlus = false,
  parensForNegative = false,
  semantic = false,
  className = '',
}: CurrencyDisplayProps) {
  return (
    <FinancialFigure
      cents={cents}
      variant="table"
      showPlus={showPlus}
      parensForNegative={parensForNegative}
      semantic={semantic}
      className={className}
    />
  );
}
