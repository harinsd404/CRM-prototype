// typescript-eslint는 아직 TypeScript 7 API를 지원하지 않는다 (typescript-eslint#10940).
// 그래서 typescript-eslint 계열 패키지에는 TS 6 호환 패키지(@typescript/typescript6)를 따로 물려 준다.
// 앱 빌드·typecheck(tsc)는 그대로 typescript@7을 쓴다. typescript-eslint가 TS 7을 지원하면 이 파일을 지운다.
const TS6 = "npm:@typescript/typescript6@6.0.2";

module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name === "typescript-eslint" || pkg.name?.startsWith("@typescript-eslint/")) {
        if (pkg.peerDependencies?.typescript) {
          delete pkg.peerDependencies.typescript;
          pkg.dependencies = { ...pkg.dependencies, typescript: TS6 };
        }
      }
      return pkg;
    },
  },
};
