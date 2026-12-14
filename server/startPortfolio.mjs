import { createPortfolioServer } from './portfolio.mjs';

const port = Number(process.env.PORT ?? 4317);
createPortfolioServer().listen(port, '0.0.0.0', () => {
  console.log('Aha Portfolio listening on port ' + port);
});
