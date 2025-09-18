//SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./UniswapV2Pair.sol";

contract UniswapV2Factory {
    // 存储所有交易对的映射
    mapping(address => mapping(address => address)) public getPair;
    // 存储所有交易对地址的数组
    address[] public allPairs;
    
    // 事件
    event PairCreated(address indexed token0, address indexed token1, address pair, uint256);
    
    // 获取所有交易对的数量
    function allPairsLength() external view returns (uint256) {
        return allPairs.length;
    }
    
    // 创建新的交易对
    function createPair(address tokenA, address tokenB) external returns (address pair) {
        require(tokenA != tokenB, "IDENTICAL_ADDRESSES");
        (address token0, address token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        require(token0 != address(0), "ZERO_ADDRESS");
        require(getPair[token0][token1] == address(0), "PAIR_EXISTS");
        
        // 创建新的UniswapV2Pair合约
        bytes memory bytecode = type(UniswapV2Pair).creationCode;
        bytes32 salt = keccak256(abi.encodePacked(token0, token1));
        
        assembly {
            pair := create2(0, add(bytecode, 32), mload(bytecode), salt)
        }
        
        // 初始化交易对合约
        UniswapV2Pair(pair).initialize(token0, token1);
        
        // 记录交易对
        getPair[token0][token1] = pair;
        getPair[token1][token0] = pair; // 填充反向映射
        allPairs.push(pair);
        
        emit PairCreated(token0, token1, pair, allPairs.length);
    }
    
    // 查询交易对（支持任意顺序）
    function findPair(address tokenA, address tokenB) external view returns (address pair) {
        return getPair[tokenA][tokenB] != address(0) ? getPair[tokenA][tokenB] : getPair[tokenB][tokenA];
    }
    
    // 检查交易对是否存在
    function pairExists(address tokenA, address tokenB) external view returns (bool) {
        return getPair[tokenA][tokenB] != address(0) || getPair[tokenB][tokenA] != address(0);
    }
}
