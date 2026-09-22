export {
  TrendLineChart,
  type TrendLineChartPoint,
  type TrendLineChartProps,
  type TrendLineChartTooltipExtra,
} from './trend-line-chart.js'
export { DriverPanel, MixDonut, MixLegend } from './driver-visuals.js'

/**
 * Recharts primitives are re-exported through core-ui so app packages compose
 * charts via @quiver/core-ui (the charting boundary) without taking a direct
 * dependency on recharts. Pair these with the ChartContainer wrapper in
 * ./components/ui/chart.
 */
export {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
