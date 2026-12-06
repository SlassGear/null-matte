# 第三方组件

- 界面组件来自 [shadcn/ui](https://github.com/shadcn-ui/ui)，MIT。默认主题及组件样式保持原样，项目只调整导入别名并补齐滑杆的辅助访问标签。Radix UI、React、Vite、Tailwind CSS、Lucide、fflate、fast-png 等依赖及版本由 pnpm 锁文件记录。
- 色键实现复用同工作区独立旧版工坊的算法，迁入后不依赖旧项目或其运行环境。
- 动画 WebP 由 [libwebp 1.6.0](https://github.com/webmproject/libwebp/tree/v1.6.0) 提供。使用单线程 Emscripten SDK 4.0.23 编译，保留上游 COPYING 和 PATENTS。桥接源码和重建脚本在 `scripts/`，编译产物和 SHA-256 在 `src/codec/vendor/`。普通构建直接使用随项目提供的 WASM，不连外部 CDN。
