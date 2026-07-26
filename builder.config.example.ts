import { defineBuilderConfig } from '@afilmory/builder'

const BASE_PATH = process.env.BASE_PATH || ''

export default defineBuilderConfig(() => ({
  plugins: [],
  storage: {
    provider: 'local',
    basePath: '/photos',
    baseUrl: `${BASE_PATH}/originals/`,
    excludeRegex: '\\.(tmp|cache|DS_Store|Thumbs\\.db)$',
  },
  system: {
    processing: {
      defaultConcurrency: 4,
      enableLivePhotoDetection: true,
      digestSuffixLength: 8,
    },
    observability: {
      showProgress: true,
      showDetailedStats: true,
      logging: {
        verbose: false,
        level: 'info',
        outputToFile: false,
      },
      performance: {
        worker: {
          workerCount: 4,
          timeout: 60_000,
          useClusterMode: false,
          workerConcurrency: 1,
        },
      },
    },
  },
}))
