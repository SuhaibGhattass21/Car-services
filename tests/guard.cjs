if (
  process.env.APP_ENV !== 'test' ||
  process.env.DB_NAME !== 'automotive_test' ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST) ||
  !/^redis:\/\/(localhost|127\.0\.0\.1):\d+$/.test(process.env.REDIS_URL)
)
  throw Error('Tests require a disposable loopback automotive_test database and local Redis')
