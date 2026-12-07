# References

The frontend is built for Node 24 and uses Vite 7 with its React plugin. Dependencies are pinned in the repository lockfile. The following primary references informed runtime integration decisions.

- [Vite runtime and build requirements](https://vite.dev/guide/)
- [Mongoose transaction semantics](https://mongoosejs.com/docs/transactions.html)
- [KafkaJS consumer groups, offset management and heartbeats](https://kafka.js.org/docs/consuming)
- [Razorpay Standard Checkout integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/)
- [Apache Kafka Docker image](https://hub.docker.com/r/apache/kafka)
- [Mailpit documentation](https://mailpit.axllent.org/docs/)

## Visual assets

The repository includes locally served Unsplash photography. The images used on the landing page are [studio interior](https://images.unsplash.com/photo-1600948836101-f9ffda59d250), [styling](https://images.unsplash.com/photo-1562322140-8baeececf3df), [beauty equipment](https://images.unsplash.com/photo-1527799820374-dcf8d9d4a388) and [beauty tools](https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9). See the [Unsplash license](https://unsplash.com/license).

DM Sans and Instrument Serif are bundled through Fontsource. Lucide supplies interface icons. Package license files accompany their respective installed distributions.
