# Market Lens

A data-only Indian markets workspace. The current version uses no generated prices, candles, signals or fills.

## Run locally

Use Node.js 22 or later. From this folder, run:

    node server.cjs

Open http://127.0.0.1:4187. Open http://127.0.0.1:4187/setup to enter your Analytics Token in a masked browser field. The token is validated with Upstox. On Windows, the setup page can remember it in OS-protected storage for the current Windows user. Uncheck Remember on this PC for a session-only connection. The launcher opens the dashboard directly when a saved token is available. The public Upstox instrument catalogue can load without a token. The local server binds to 127.0.0.1 only.

On Windows, double-click Open-Market-Lens-Setup.cmd or Start-Market-Lens.cmd. The launcher starts at port 4187 and moves to the next available local port if needed. Use the address it opens or prints. Keep the window open while using the dashboard. You can also set UPSTOX_ACCESS_TOKEN and MARKET_PRIVATE_ACCESS=confirmed directly in your local server environment.

The local server bridges the Upstox V3 stream to the browser. It subscribes to the watchlist, the visible catalogue page, and up to 400 combined instrument keys, including option contracts in the selected chain. It displays quote updates from the provider and falls back to quote snapshots every 15 seconds if the stream is unavailable. Option open interest comes from the option chain snapshot. Vercel also supports streaming through the authenticated project. The stream reconnects periodically to stay within function duration limits.

The catalogue is paginated for NSE, BSE and MCX. It covers the active instruments Upstox publishes, rather than claiming exchange-wide coverage independent of the provider. Search index, stock, futures and individual option contract names. Select an NSE or BSE index or stock in the catalogue to search for its option expiries. MCX option contracts can be browsed and quoted individually when available. Upstox does not offer its option-chain endpoint for MCX.

The Gold Futures and Silver Futures cards automatically select the nearest unexpired standard MCX contracts from Upstox. Set UPSTOX_GOLD_KEY or UPSTOX_SILVER_KEY only if you want to pin a specific contract. The full TradingView chart uses its default continuous metal symbols for those cards. The real contract named in the quote may differ from the continuous chart.

## Private deployment

The project includes Vercel API handlers. In Vercel Project Settings, set Deployment Protection to Vercel Authentication for All Deployments. Verify that an incognito browser cannot access the production URL or its APIs. Add UPSTOX_ACCESS_TOKEN as a Sensitive environment variable for Production only, then add MARKET_PRIVATE_ACCESS=confirmed to Production and redeploy. Upstox data is for personal use and cannot be redistributed to other users. Do not commit credentials, enable a public live deployment with a personal token, or put the token in browser code.

Market-priced paper fills and historical replay are unavailable in this version. No broker order endpoints are called.

Sources: https://upstox.com/developer/api-documentation/instruments/ and https://upstox.com/developer/api-documentation/api-usage-policy/


## Dashboard candles

The chart displays Upstox OHLC data for the selected instrument at hourly, daily, weekly, monthly, and yearly intervals. The yearly view aggregates monthly candles. TradingView Lightweight Charts is used when its CDN loads, with a local canvas fallback that renders the same data if it does not. Pine indicators remain available in the full TradingView chart through the external link. These are candle snapshots, independent of the quote stream.

After updating the app, restart the local server so it loads the candle endpoint. A token from an older version must be entered once in local setup to enable Remember on this PC. If the saved token expires or is revoked, enter a replacement in setup.


## Research workspace

Search NSE/BSE names from the home page. Open a symbol for chart, session high/low, option expiries, PCR, fundamentals and headlines where supported by Upstox. Company ratios apply to stocks with an ISIN. Option chain depends on the selected underlying and expiry.

The daily CALL and PUT watchlists rank NSE F&O-eligible underlying stocks by their latest session's percentage move versus the previous close. They are research watchlists and do not rank individual option contracts.

OHLC studies use price alignment with moving averages, a prior range break, RSI and engulfing patterns. Fibonacci levels use the latest available swing. An unfinished candle can change the signal. These rules do not place orders or predict a win rate.

### ChatGPT analysis

Set OPENAI_API_KEY as a Sensitive Production secret after enabling All Deployments protection. The API uses the Responses API with gpt-5-mini by default. Optionally set OPENAI_MODEL to a supported model in the server environment. AI is invoked only when Explain with AI is clicked. The request contains qualitative rule outcomes, without raw Upstox quotes, candles, news, or account data. A separate OpenAI API project and usage quota are required.
