import { Chart, type ChartConfiguration } from 'chart.js/auto';
import { COLORS } from '../shared/constants';

let chart: Chart | null = null;

export function renderTrafficChart(
  canvas: HTMLCanvasElement,
  internalBytes: number,
  externalBytes: number,
  animate = true
): void {
  const internalMB = internalBytes / (1024 * 1024);
  const externalMB = externalBytes / (1024 * 1024);

  const config: ChartConfiguration<'doughnut'> = {
    type: 'doughnut',
    data: {
      labels: ['Внутренний', 'Внешний'],
      datasets: [
        {
          data: [internalMB, externalMB],
          backgroundColor: [COLORS.safe, COLORS.danger],
          borderColor: '#1A1A1B',
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: animate
        ? { duration: 450, easing: 'easeOutQuart' }
        : false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#e8e8e8', font: { size: 11 }, padding: 12 },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const v = ctx.parsed as number;
              return ` ${ctx.label}: ${v < 1024 ? v.toFixed(1) + ' МБ' : (v / 1024).toFixed(2) + ' ГБ'}`;
            },
          },
        },
      },
    },
  };

  if (chart) {
    chart.data.datasets[0].data = [internalMB, externalMB];
    chart.update(animate ? 'active' : 'none');
    return;
  }

  chart = new Chart(canvas, config);
}
